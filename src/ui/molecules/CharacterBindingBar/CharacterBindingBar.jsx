import React, { useMemo } from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { SafeImage } from '../../atoms/SafeImage/SafeImage.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { Dropdown } from '../Dropdown/Dropdown.jsx';
import { AvatarStack } from '../AvatarStack/AvatarStack.jsx';
import { SettingsExpander } from '../SettingsCard/SettingsCard.jsx';
import './CharacterBindingBar.css';

function toInitials(name, fallback = 'CH') {
  const clean = String(name || '').trim();
  if (!clean) return fallback;
  return clean.slice(0, 2).toUpperCase();
}

/**
 * CharacterLinkActionButton — M3 circular row-tail binding button (modeled after `PersonaPicker`).
 */
export function CharacterLinkActionButton({
  targetLabel = 'preset',
  linkedCharacters = [],
  activeCharacter = null,
  activeCharacterBoundOther = '',
  onToggleActiveCharacter,
  disabled = false,
  className = '',
}) {
  const activeAvatar = activeCharacter?.avatar || activeCharacter?.id || '';
  const hasRealActive = Boolean(activeAvatar);
  const isLinkedToActive = Boolean(
    hasRealActive &&
      linkedCharacters.some((c) => (c.avatar || c.id) === activeAvatar),
  );

  const leadItem = useMemo(() => {
    if (isLinkedToActive && activeCharacter) {
      return {
        name: activeCharacter.name || 'Character',
        avatarUrl: activeCharacter.thumbnailUrl || activeCharacter.avatarUrl || null,
        initials: activeCharacter.initials || toInitials(activeCharacter.name),
      };
    }
    const first = linkedCharacters[0];
    if (!first) return null;
    return {
      name: first.name || first.avatar || 'Character',
      avatarUrl: first.thumbnailUrl || first.avatarUrl || null,
      initials: first.initials || toInitials(first.name || first.avatar),
    };
  }, [isLinkedToActive, activeCharacter, linkedCharacters]);

  const extraCount = Math.max(0, linkedCharacters.length - 1);

  if (!hasRealActive && !leadItem) {
    return null;
  }

  const activeName = activeCharacter?.name || 'current character';
  let tooltip;
  if (!hasRealActive && leadItem) {
    tooltip = `Bound to ${leadItem.name}${extraCount > 0 ? ` (+${extraCount} more)` : ''}`;
  } else if (isLinkedToActive) {
    tooltip = `Bound to ${activeName}${
      extraCount > 0 ? ` (+${extraCount} more)` : ''
    } — click to unbind`;
  } else if (leadItem) {
    tooltip = `Bound to ${leadItem.name}${
      extraCount > 0 ? ` (+${extraCount} more)` : ''
    } — click to also bind ${activeName}${
      activeCharacterBoundOther ? ` (replaces "${activeCharacterBoundOther}")` : ''
    }`;
  } else {
    tooltip = `Bind "${targetLabel}" to ${activeName}${
      activeCharacterBoundOther ? ` (replaces "${activeCharacterBoundOther}")` : ''
    }`;
  }

  const isInteractive = hasRealActive && Boolean(onToggleActiveCharacter) && !disabled;

  return (
    <Tooltip content={tooltip}>
      <button
        type="button"
        disabled={!isInteractive}
        aria-label={tooltip}
        className={`bb-char-link-btn ${
          leadItem ? 'has-linked-avatar' : 'is-empty-link'
        } ${isLinkedToActive ? 'is-linked-current' : ''} ${className}`.trim()}
        onClick={(e) => {
          e.stopPropagation();
          if (isInteractive) {
            onToggleActiveCharacter(!isLinkedToActive);
          }
        }}
      >
      {leadItem ? (
        <span className="bb-char-link-btn__badge">
          <SafeImage portrait
            src={leadItem.avatarUrl}
            alt=""
            draggable={false}
            className="bb-char-link-btn__img"
            fallback={
              <span className="bb-char-link-btn__initials">{leadItem.initials}</span>
            }
          />
          {extraCount > 0 && (
            <span className="bb-char-link-btn__more">+{extraCount}</span>
          )}
        </span>
      ) : (
        <Icon name="link" size={15} />
      )}
      </button>
    </Tooltip>
  );
}

/**
 * CharacterBindingBar — M3 tonal binding strip displaying characters bound to an entity (e.g. Preset),
 * with 1-click active character bind/unbind, bound character avatar chips, and character picker.
 */
export function CharacterBindingBar({
  entityName = '',
  entityLabel = 'preset',
  description = 'Auto-load preset when a bound character opens',
  showAvatarStack = false,
  inline = false,
  linkedCharacters = [],
  availableCharacters = [],
  activeCharacter = null,
  activeCharacterBoundOther = '',
  onBindCharacter,
  onUnbindCharacter,
  onUnbindAll,
  onSelectCharacter,
  collapsible = true,
  defaultOpen = false,
  disabled = false,
  className = '',
}) {
  const activeAvatar = activeCharacter?.avatar || activeCharacter?.id || '';
  const hasRealActive = Boolean(activeAvatar);
  const isActiveLinkedHere = Boolean(
    hasRealActive &&
      linkedCharacters.some((c) => (c.avatar || c.id) === activeAvatar),
  );

  const pickerOptions = useMemo(() => {
    const linkedSet = new Set(linkedCharacters.map((c) => c.avatar || c.id));
    return availableCharacters
      .filter((c) => {
        const av = c.avatar || c.id;
        return av && (inline || !linkedSet.has(av));
      })
      .map((c) => ({
        value: c.avatar || c.id,
        label: c.name || c.avatar || c.id,
        meta: !inline && c.boundPresetName ? `→ ${c.boundPresetName}` : '',
        character: c,
        bound: linkedSet.has(c.avatar || c.id),
      }))
      .sort((a, b) => Number(b.bound) - Number(a.bound));
  }, [availableCharacters, linkedCharacters, inline]);

  const activeName = activeCharacter?.name || 'Current Character';
  const canClearAll = linkedCharacters.length > 1 && Boolean(onUnbindAll);

  const quickBindTooltip = isActiveLinkedHere
    ? `Bound to ${activeName} — click to unbind`
    : `Bind "${entityName}" to ${activeName}${
        activeCharacterBoundOther ? ` (replaces "${activeCharacterBoundOther}")` : ''
      }`;

  if (inline) {
    return (
      <div className={`bb-char-bind-inline ${className}`.trim()} role="group" aria-label="Bound characters">
        <Dropdown options={pickerOptions} value="" allowStars={false}
          disabled={disabled || pickerOptions.length === 0}
          placeholder="Add character" searchPlaceholder="Search characters..."
          className="bb-char-bind-inline__picker"
          onChange={(avatar) => {
            if (!avatar) return;
            if (pickerOptions.find((opt) => opt.value === avatar)?.bound) onUnbindCharacter?.(avatar);
            else onBindCharacter?.(avatar);
          }}
          renderOptionLead={(opt) => (
            <span className="bb-char-bind-option__portrait">
              <SafeImage portrait src={opt.character.thumbnailUrl || opt.character.avatarUrl || null}
                alt="" draggable={false} className="bb-char-bind-option__img"
                fallback={<span>{opt.character.initials || toInitials(opt.label)}</span>} />
            </span>
          )}
          renderOptionTail={(opt) => (
            <Button variant="b2" size="sm" icon={opt.bound ? 'unlink' : 'link'}
              active={opt.bound} disabled={disabled} aria-pressed={opt.bound}
              title={`${opt.bound ? 'Unbind' : 'Bind'} ${opt.label}`}
              aria-label={`${opt.bound ? 'Unbind' : 'Bind'} ${opt.label}`}
              onClick={() => {
                if (opt.bound) onUnbindCharacter?.(opt.value);
                else onBindCharacter?.(opt.value);
              }} />
          )} />
        <div className="bb-char-bind-inline__characters">
          {linkedCharacters.length > 0 ? (
            <span className="bb-char-bind-inline__bound" aria-label={`Bound characters: ${linkedCharacters.map((ch) => ch.name || ch.avatar || ch.id).join(', ')}`}>
              <span className="bb-char-bind-bar__empty">{linkedCharacters.length} bound characters</span>
              <AvatarStack size={28} maxVisible={4} items={linkedCharacters.map((ch) => ({
                id: ch.avatar || ch.id,
                name: ch.name || ch.avatar || ch.id,
                initials: ch.initials,
                avatarUrl: ch.thumbnailUrl || ch.avatarUrl || null,
                title: `Bound to ${ch.name || ch.avatar || ch.id}`,
              }))} />
            </span>
          ) : (
            <span className="bb-char-bind-inline__empty">
              <span className="bb-char-bind-bar__empty">No characters bound yet</span>
              <span className="bb-char-bind-inline__empty-stack" aria-hidden="true">
                <span /><span />
              </span>
            </span>
          )}
        </div>
        <Button variant="b2" size="sm" icon={isActiveLinkedHere ? 'unlink' : 'link'}
          className="bb-char-bind-inline__current" active={isActiveLinkedHere}
          disabled={disabled || !hasRealActive}
          aria-pressed={isActiveLinkedHere}
          title={hasRealActive ? quickBindTooltip : `Open a character to bind this ${entityLabel}`}
          aria-label={hasRealActive ? quickBindTooltip : `Open a character to bind this ${entityLabel}`}
          onClick={() => {
            if (isActiveLinkedHere) onUnbindCharacter?.(activeAvatar);
            else if (hasRealActive) onBindCharacter?.(activeAvatar);
          }} />
      </div>
    );
  }

  return (
    <SettingsExpander
      title="Bound Characters"
      description={description}
      defaultOpen={defaultOpen}
      forceOpen={!collapsible}
      paddedContent
      className={`bb-char-bind-bar ${className}`.trim()}
      badge={
        <Badge counter
          variant={linkedCharacters.length > 0 ? 'tonal' : 'neutral'}
          size="sm"
          mono
        >
          {linkedCharacters.length}
        </Badge>
      }
      actions={
        <>
          {canClearAll && (
            <Button
              variant="b2"
              size="sm"
              icon="unlink"
              disabled={disabled}
              title={`Unbind all characters from "${entityName}"`}
              onClick={onUnbindAll}
            >
              Clear
            </Button>
          )}
          {showAvatarStack && linkedCharacters.length > 0 && (
            <AvatarStack
              size={24}
              maxVisible={3}
              items={linkedCharacters.map((character) => ({
                id: character.avatar || character.id,
                name: character.name || character.avatar || character.id,
                initials: character.initials,
                avatarUrl: character.thumbnailUrl || character.avatarUrl || null,
                title: `Bound to ${character.name || character.avatar || character.id}`,
              }))}
            />
          )}
          {hasRealActive && (
            <Tooltip content={quickBindTooltip}>
              <Button
                variant="b2"
                size="sm"
                icon="link"
                active={isActiveLinkedHere}
                disabled={disabled}
                aria-pressed={isActiveLinkedHere}
                aria-label={quickBindTooltip}
                onClick={() => {
                  if (isActiveLinkedHere) {
                    onUnbindCharacter?.(activeAvatar);
                  } else {
                    onBindCharacter?.(activeAvatar);
                  }
                }}
              />
            </Tooltip>
          )}
        </>
      }
    >
      {linkedCharacters.length > 0 ? (
        <div className="bb-char-bind-bar__chips" role="list">
          {linkedCharacters.map((ch) => {
            const av = ch.avatar || ch.id;
            const name = ch.name || av;
            const thumb = ch.thumbnailUrl || ch.avatarUrl || null;
            const isCurrent = Boolean(activeAvatar && av === activeAvatar);

            return (
              <div
                key={av}
                role="listitem"
                className={`bb-char-bind-chip ${isCurrent ? 'is-current' : ''}`}
              >
                <Tooltip
                  content={
                    isCurrent
                      ? `${name} (currently open character)`
                      : `Switch to character "${name}"`
                  }
                >
                  <button
                    type="button"
                    className="bb-char-bind-chip__main"
                    onClick={() => {
                      if (!isCurrent) onSelectCharacter?.(av);
                    }}
                  >
                    <span className="bb-char-bind-chip__avatar">
                      <SafeImage portrait
                        src={thumb}
                        alt=""
                        draggable={false}
                        className="bb-char-bind-chip__img"
                        fallback={
                          <span className="bb-char-bind-chip__initials">
                            {ch.initials || toInitials(name)}
                          </span>
                        }
                      />
                    </span>
                    <span className="bb-char-bind-chip__name">{name}</span>
                  </button>
                </Tooltip>
                <Tooltip content={`Unbind "${name}" from "${entityName}"`}>
                  <button
                    type="button"
                    disabled={disabled}
                    className="bb-char-bind-chip__rm"
                    aria-label={`Unbind ${name}`}
                    onClick={() => onUnbindCharacter?.(av)}
                  >
                    <Icon name="close" size={11} />
                  </button>
                </Tooltip>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bb-char-bind-bar__empty">
          Not bound to any character yet — auto-loads when a bound character is opened.
        </div>
      )}

      {pickerOptions.length > 0 && (
        <Dropdown
          options={pickerOptions}
          value=""
          onChange={(selectedAvatar) => {
            if (selectedAvatar) onBindCharacter?.(selectedAvatar);
          }}
          allowStars={false}
          disabled={disabled}
          placeholder="+ Bind another character..."
          searchPlaceholder="Search characters..."
          className="bb-char-bind-bar__picker"
        />
      )}
    </SettingsExpander>
  );
}

import { isDemoCardId } from '@core/cards/cardsApi.js';

/**
 * Builds the M3 export section (`Export PNG` & `Export JSON` with section divider)
 * for character card kebab menus across `CharacterTome`.
 */
export function buildCardExportKebabItems(card, onExportCard) {
  const id = card?.id || card?.avatar || '';
  const avatarName = String(card?.avatar || id).toLowerCase();
  const isJsonOnly = avatarName.endsWith('.json');
  const isHidden = !card || !id || Boolean(card.isGroup) || isDemoCardId(id);

  return [
    {
      id: 'div-export',
      divider: true,
      hidden: isHidden,
    },
    {
      id: 'export-png',
      label: 'Export PNG',
      icon: 'fileExport',
      hidden: isHidden,
      disabled: isJsonOnly,
      title: isJsonOnly
        ? 'JSON-only card has no embedded PNG image'
        : 'Export PNG card with embedded metadata',
      onClick: () => onExportCard?.(id, 'png'),
    },
    {
      id: 'export-json',
      label: 'Export JSON',
      icon: 'fileExport',
      hidden: isHidden,
      title: 'Export SillyTavern JSON card metadata',
      onClick: () => onExportCard?.(id, 'json'),
    },
  ];
}


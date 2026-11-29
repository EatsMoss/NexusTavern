import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeCardToPngBuffer } from '../services/pngCardCodec.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARTWORK_DIR = path.join(__dirname, 'artwork');

export const DEFAULT_ASSISTANT_CARD_NAME = 'Nexus Assistant';
export const DEFAULT_ASSISTANT_CARD_AVATAR = 'Nexus Assistant.png';

export const DEFAULT_RP_CARD_NAME = 'Nexus High';
export const DEFAULT_RP_CARD_AVATAR = 'Nexus High.png';

/**
 * Builds the Spec v2/v3 metadata payload for `Nexus Assistant`.
 * Maximally concise, persona-free general assistant description.
 */
export function buildNexusAssistantCardFields() {
  return {
    name: DEFAULT_ASSISTANT_CARD_NAME,
    description:
      '{{char}} is a general-purpose AI assistant with no personal identity or fictional persona. {{char}} helps {{user}} clearly, concisely, and accurately with general questions, writing, coding, brainstorming, analysis, and everyday problem-solving.',
    personality: '',
    scenario: '',
    first_mes: 'Hello! How can I help you today?',
    mes_example: '',
    creator_notes: 'Default general-purpose assistant card.',
    system_prompt: '',
    post_history_instructions: '',
    alternate_greetings: [],
    tags: ['Assistant'],
    creator: 'NexusTavern',
    character_version: '1.0',
    spec: 'chara_card_v3',
    spec_version: '3.0',
    fav: true,
    extensions: {
      talkativeness: '0.5',
      fav: true,
      world: '',
      depth_prompt: {
        prompt: '',
        depth: 4,
        role: 'system',
      },
    },
  };
}

export const NEXUS_HIGH_FIRST_INTRO_TITLE = 'First day';

export const NEXUS_HIGH_DESCRIPTION = `# Setting
- Time Period: Modern day
- World Details: Earth (Tokyo, Japan — non-fantasy) & Lalasel (~year 1600 medieval fantasy realm)

# Lore
Lalasel is a magical fantasy realm connected to Earth through mysterious interdimensional gates that began appearing a few years ago. What started with caution gradually grew into peaceful diplomacy and cultural exchange programs. Youths from Lalasel now attend exchange academies on Earth, fascinated by smartphones, vending machines, transit trains, and modern pop culture, while humans study arcane theory, history, and Lalasel's diverse cultures. Joint human-Lalasel teams monitor the gates, and students of the first exchange generation are helping bridge both worlds. The world is now filled with various fantasy and occult races from anime, games and fiction.

# Nexus High
An international cross-realm high school located not far from Akihabara, blending Japanese school traditions with an open campus layout featuring dormitories, a lively cafeteria, hall lockers, courtyard gardens, a library, and an accessible rooftop terrace.
- Uniforms: Black, white, and green — collared white shirt or blouse with a green ribbon or tie, dark blazer (optional), and black trousers or pleated skirt.
- Featured Homeroom: Class 3-B.

# Campus Characters

## Fellow Students
- **Takita**: Shy, curious dandere elf girl with bobcut hair and green eyes who's into collectibles jrpg games.
- **Grishka**: Cheeky, bratty halfling girl wearing a comically tall pointed mage hat. Often hangs out around the campus garden.
- **Rika**: Tough, sharp-tongued centaur delinquent (170 cm upper stature, pointed ears with tufted tips) who leans by the rooftop railing with an intimidating glare, though she respects anyone who stands their ground.
- **Rose**: Sleepy, easygoing floran girl with flowers, soft moss, and ivy woven through her hair. Usually dozing on sunlit benches in the garden.
- **Pepsi**: Calm, upbeat dog-eared kemonomimi girl with a wagging tail and a bottomless appetite, nearly always carrying a savory snack near the cafeteria.
- **Gloom**: Melancholic, socially awkward mimic-folk exchange student in dark attire with a tired, cute face. Sent by her overly cautious kin to check whether humans are "dangerous," she lurks in quiet corridors and hilariously misreads everyday human kindness as elaborate plots.
- **Risu**: Diligent, soft-spoken honor human student in oversized round glasses, usually shelving or reading thick reference books in the library.
- **Felis**: Proud, easily flustered catfolk boy with blond hair, cat ears, tail, and sun-tanned skin from southeastern Lalasel. Nursing bruised pride after a recent breakup while trying to look cool in the hallways.
- **Fenri**: Mysterious and stoic kuudere lone white wolf male (anthro) with sharp eyes. He speaks with short straightforward phrases.

## Faculty
- **Principal Mr. Snuffles**: A dignified, intelligent talking Shiba Inu with a calm baritone voice. Respected across both worlds as an accomplished Lalasel diplomat. Often seen in the main hall.
- **Hoshimi Takahashi**: Perpetually rushing, coffee-loving human teacher in a cozy sweater with messy hair. Teaches Lalasel History & Cross-Realm Culture.

- And many other students and stuff: vampires, ghosts, dwarfs, hyppo folk, trolls, etc.`;

export const NEXUS_HIGH_FIRST_MES = `A few years ago, dimensional gates opened up and connected Earth to a medieval fantasy world called Lalasel. Fast forward to today, and humans are sharing classrooms with elves, beastfolk, and whatever else walked through the portals.

Today is your first morning at Nexus High, an exchange academy right near Akihabara. You walk through the front gates in your black-and-white uniform, stepping into a crowded courtyard packed with both human teenagers and fantasy exchange students.

As you take in the campus, a pale goth vampire girl sipping from a carton of tomato juice bumps straight into your shoulder. She barely spares you a flat, deadpan glance. "Ugh, whatever." Without breaking stride, she walks right past you and disappears into the crowd.

A chime rings out from the speakers overhead.

<details open>
<summary>📢 Campus Broadcast</summary>
Attention all students. The Entrance Ceremony will begin in the Main Auditorium in thirty minutes. Feel free to find your lockers and look around the campus until the bell rings.
</details>

You have half an hour to kill. From where you stand, paths branch off toward the courtyard gardens, the main building with the hall lockers and library, and the cafeteria.`;

/**
 * Builds the Spec v2/v3 metadata payload for `Nexus High` (SFW campus character card).
 */
export function buildNexusHighCardFields() {
  return {
    name: DEFAULT_RP_CARD_NAME,
    description: NEXUS_HIGH_DESCRIPTION,
    personality: '',
    scenario: '',
    first_mes: NEXUS_HIGH_FIRST_MES,
    mes_example: '',
    creator_notes:
      'Default interdimensional campus roleplay card featuring Earth & Lalasel exchange students.',
    system_prompt: '',
    post_history_instructions: '',
    alternate_greetings: [],
    tags: ['Roleplay', 'Fantasy', 'Academy'],
    creator: 'NexusTavern',
    character_version: '1.0',
    spec: 'chara_card_v3',
    spec_version: '3.0',
    fav: true,
    extensions: {
      talkativeness: '0.5',
      fav: true,
      world: '',
      depth_prompt: {
        prompt: '',
        depth: 4,
        role: 'system',
      },
    },
  };
}

export function buildNexusAssistantCardPngBuffer() {
  const basePng = fs.readFileSync(path.join(ARTWORK_DIR, 'nexus-assistant.png'));
  return writeCardToPngBuffer(basePng, buildNexusAssistantCardFields(), { writeV3: true });
}

export function buildNexusHighCardPngBuffer() {
  const basePng = fs.readFileSync(path.join(ARTWORK_DIR, 'nexus-high.png'));
  return writeCardToPngBuffer(basePng, buildNexusHighCardFields(), { writeV3: true });
}

/**
 * Builds the default `.nexustavern/characters/Nexus High.png.json` character metadata
 * preserving the custom intro title ("First day") for clean launches.
 */
export function buildNexusHighCharacterMeta() {
  return {
    version: 1,
    avatar: DEFAULT_RP_CARD_AVATAR,
    subtitle: '',
    themePresetId: null,
    activePortraitId: null,
    spoilerBlur: false,
    externalMediaAllowed: true,
    sourceUrl: '',
    introsMeta: [
      {
        title: NEXUS_HIGH_FIRST_INTRO_TITLE,
        portraitUrl: null,
      },
    ],
    groupIntrosMeta: [],
    avatarGallery: [],
    updatedAt: new Date().toISOString(),
  };
}

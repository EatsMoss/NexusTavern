import { normalizeLoreTerm } from './tokenizer.js';

function lexicon(words) {
  return Object.freeze(Array.from(new Set(words.map((word) =>
    word.split(' ').map(normalizeLoreTerm).join(' '),
  ))));
}

/** Compact bilingual proxies, not linguistic or semantic classification. */
export const ACTION_STATEMENT_VERBS = lexicon([
  'was', 'were', 'had', 'lived', 'worked', 'moved', 'killed', 'built', 'belonged',
  'married', 'died', 'born', 'became', 'owned', 'served', 'founded', 'joined',
  'left', 'arrived', 'returned', 'created', 'ruled',
  'был', 'была', 'были', 'жил', 'жила', 'работал', 'служил', 'погиб', 'владел',
  'родился', 'родилась', 'стал', 'стала', 'построил', 'создал', 'основал',
  'переехал', 'принадлежал', 'женился', 'умер', 'вернулся',
]);

export const INTERNAL_STATE_TERMS = lexicon([
  'felt', 'feared', 'ashamed', 'hesitated', 'doubted', 'regretted', 'couldn',
  'wouldn', 'afraid', 'guilt', 'nervous', 'anxious', 'worried', 'lonely', 'sad',
  'hope', 'despair', 'anger', 'confused', 'remembered', 'wanted', 'believed',
  'боялся', 'боялась', 'стыдно', 'стыд', 'сомневался', 'сомневалась', 'жалел',
  'жалела', 'замкнулся', 'замкнулась', 'тревога', 'тревожно', 'чувствовал',
  'чувствовала', 'грустно', 'страх', 'вина', 'одинокий', 'надежда', 'отчаяние',
  'не мог', 'не могла', 'не может', 'не хотел', 'не хотела',
]);

export const SENSORY_DETAIL_TERMS = lexicon([
  'cold', 'warm', 'damp', 'rough', 'velvet', 'shadow', 'glow', 'scent', 'whisper',
  'shiver', 'pale', 'crimson', 'red', 'blue', 'green', 'bright', 'dark', 'soft',
  'smooth', 'wet', 'dry', 'hot', 'skin', 'breath', 'sound', 'smell', 'taste',
  'холод', 'холодный', 'тепло', 'теплый', 'шершавый', 'запах', 'шепот', 'дрожь',
  'бледный', 'тень', 'свет', 'красный', 'синий', 'зеленый', 'яркий', 'темный',
  'мягкий', 'гладкий', 'мокрый', 'сухой', 'горячий', 'кожа', 'дыхание', 'звук',
  'вкус', 'бархат', 'влажный', 'багровый',
]);
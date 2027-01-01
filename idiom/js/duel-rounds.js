import { shuffleArray } from './minigames/helpers.js';

// Each pair uses the same format and similarly familiar idioms.
const PAIRS = {
  image: [
    ['frog_well', 'rabbit_tree'], ['snake_feet', 'lost_sheep'],
    ['play_cow', 'pull_seedling'], ['fox_tiger', 'blind_elephant'],
    ['cover_ears_steal', 'carve_boat'], ['paint_dragon', 'cup_snake']
  ],
  fill: [
    ['iron_needle', 'drink_source'], ['halfway_stop', 'one_cry'],
    ['scared_bird', 'self_contradict'], ['chest_bamboo', 'practice_perfect']
  ]
};

function makeQuestion(item, type, wordPool) {
  if (!item?.idiom) return null;
  if (type === 'image') {
    const distractors = shuffleArray(wordPool.filter(word => word !== item.idiom)).slice(0, 3);
    if (!item.image || distractors.length < 3) return null;
    return { item, type, answer: item.idiom, options: shuffleArray([item.idiom, ...distractors]) };
  }

  const fill = item.fillIn;
  if (!fill?.sentence?.includes(item.idiom)) return null;
  const characters = Array.from(item.idiom);
  const options = [...new Set(Array.from(fill.options || []))];
  if (characters[fill.missingIndex] !== fill.answerChar ||
      !options.includes(fill.answerChar) || options.length !== 4) return null;

  characters[fill.missingIndex] = '＿';
  return {
    item, type, answer: fill.answerChar, options: shuffleArray(options),
    prompt: fill.sentence.replaceAll(item.idiom, characters.join(''))
  };
}

export function createDuelRounds(items, previousIds = new Set()) {
  const byId = new Map(items.map(item => [item.id, item]));
  const rounds = [];
  for (const [type, pairs] of Object.entries(PAIRS)) {
    const count = type === 'image' ? 3 : 2;
    const wordPool = [...new Set(pairs.flat().map(id => byId.get(id)?.idiom).filter(Boolean))];
    const available = shuffleArray(pairs
      .map(pair => pair.map(id => makeQuestion(byId.get(id), type, wordPool)))
      .filter(pair => pair.every(Boolean)));
    available.sort((a, b) => {
      const repeats = pair => pair.filter(({ item }) => previousIds.has(item.id)).length;
      return repeats(a) - repeats(b);
    });
    if (available.length < count) return [];
    rounds.push(...available.slice(0, count).map(pair => shuffleArray(pair)));
  }
  return shuffleArray(rounds);
}

export function scoreDuelAnswer(question, answer, doubled) {
  return answer === question.answer ? (doubled ? 2 : 1) : 0;
}

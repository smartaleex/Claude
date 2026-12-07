/* ============================================================
   links-hard.js — Links at Hard and Expert.

   Hard: at least three herrings per puzzle, and two or more groups
   that need a step of thought (things with a bridge, homophones,
   anagrams, words before or after).
   Expert: every group is lateral or wordplay, and there is a decoy
   group: five or more words that look like a category, only four of
   which really belong anywhere together.

   Each herring is noted above its puzzle with why only one split
   works, so the logic can be rechecked. `why` on a group is shown
   after it is solved: the explanation is the reward, as in Cryptic.
   ============================================================ */

const P = (...groups) => ({ groups: groups.map(([name, words, why], i) => ({ name, level: i + 1, words, ...(why ? { why } : {}) })) });

export const HARD = [
  // GUITAR has keys (tuning keys) and a bridge; with it in keys, bridges are one short.
  P(['Things with keys', ['MAP', 'FLORIDA', 'LAPTOP', 'CAR'], 'A map key, the Florida Keys, a keyboard, car keys.'],
    ['Things with a bridge', ['NOSE', 'GLASSES', 'GUITAR', 'SHIP'], 'Bridge of the nose, of glasses, of a guitar, a ship’s bridge.'],
    ['Things with a crown', ['TOOTH', 'KING', 'PINEAPPLE', 'ROAD'], 'A road’s crown is the raised middle.'],
    ['Things with a tongue', ['SHOE', 'BELL', 'BUCKLE', 'FLAME'], 'A bell’s clapper and a buckle’s prong are both called the tongue.']),
  // EYE (an eye part, and sounds like I); TEE (golf, and sounds like T); WEDGE (golf, and starts with WE).
  P(['Parts of the eye', ['IRIS', 'LENS', 'PUPIL', 'RETINA']],
    ['On a golf course', ['TEE', 'IRON', 'ROUGH', 'BUNKER']],
    ['Sound like letters', ['EYE', 'QUEUE', 'WHY', 'ARE'], 'I, Q, Y and R.'],
    ['Start with a pronoun', ['USHER', 'ITCH', 'MEDAL', 'WEDGE'], 'US-her, IT-ch, ME-dal, WE-dge.']),
  // REIGN (royal, sounds like rain, and an anagram of NIGER); PANEL (TV, and an anagram of NEPAL).
  P(['Royal regalia', ['THRONE', 'CROWN', 'SCEPTRE', 'ORB']],
    ['On a TV talk show', ['HOST', 'GUEST', 'AUDIENCE', 'PANEL']],
    ['Sound like weather', ['REIGN', 'HALE', 'MISSED', 'SON'], 'Rain, hail, mist, sun.'],
    ['Anagrams of countries', ['PAINS', 'PURE', 'MOAN', 'MAIL'], 'Spain, Peru, Oman, Mali.']),
  // RECORD (break a record, or a DJ's); ICE (break the ice, or ice cream); DECK (DJ, or cards).
  P(['Things you break', ['RECORD', 'NEWS', 'ICE', 'PROMISE']],
    ['DJ gear', ['DECK', 'MIXER', 'CROSSFADER', 'TURNTABLE']],
    ['___ CREAM', ['SUN', 'SOUR', 'CLOTTED', 'SHAVING']],
    ['Hidden card games', ['SNAPSHOT', 'BRIDGET', 'WHISTLE', 'BRAGGING'], 'SNAP, BRIDGE, WHIST, BRAG.']),
  // TAN (brown, beach, tangent); COS (maths, or a lettuce); TOO sounds like a number.
  P(['Shades of brown', ['CHESTNUT', 'MOCHA', 'TAUPE', 'HAZEL']],
    ['Beach day', ['TOWEL', 'UMBRELLA', 'ESKY', 'ZINC']],
    ['Maths functions', ['SINE', 'COS', 'LOG', 'TAN'], 'Tangent, sine, cosine, logarithm.'],
    ['Sound like numbers', ['WON', 'TOO', 'ATE', 'FOR']]),
  // COROLLA (a Toyota, and a flower part: the petals as a whole).
  P(['Toyotas', ['COROLLA', 'CAMRY', 'HILUX', 'LANDCRUISER']],
    ['Parts of a flower', ['PETAL', 'SEPAL', 'STAMEN', 'PISTIL'], 'Corolla is a flower part too: the petals together.'],
    ['___ LEAGUE', ['IVY', 'PREMIER', 'BIG', 'JUSTICE']],
    ['Anagrams of STEAL', ['SLATE', 'LEAST', 'TALES', 'STALE']]),
  // NUT (shell, or nutcase); EGG (shell, or eggplant); POT (pot plant, and TOP backwards).
  P(['Things with shells', ['EGG', 'TURTLE', 'TACO', 'OYSTER']],
    ['___CASE', ['NUT', 'BOOK', 'BRIEF', 'PILLOW']],
    ['___ PLANT', ['POWER', 'HOUSE', 'SPIDER', 'POT']],
    ['A new word backwards', ['STRESSED', 'LIVE', 'STRAW', 'DIAPER'], 'Desserts, evil, warts, repaid.']),
  // TIGER (shark or golfer); BULL (shark or Red Bull).
  P(['Sharks', ['BULL', 'NURSE', 'HAMMERHEAD', 'MAKO']],
    ['Golfers, first names', ['TIGER', 'RORY', 'ADAM', 'GREG'], 'Woods, McIlroy, Scott, Norman.'],
    ['RED ___', ['WINE', 'CARPET', 'HERRING', 'BACK'], 'A redback, the spider.'],
    ['Sound like sea creatures', ['SOUL', 'PLACE', 'MUSCLE', 'WAIL'], 'Sole, plaice, mussel, whale.']),
  // MARTIN (a Steve, or a bird); WATER (a bed, or the sea); CODE (hides COD, or goes with the DATE/TARGET business words).
  P(['Famous Steves', ['IRWIN', 'JOBS', 'WAUGH', 'MARTIN']],
    ['Words before DATE', ['BLIND', 'DUE', 'PLAY', 'TARGET']],
    ['Kinds of bed', ['BUNK', 'KING', 'SOFA', 'WATER']],
    ['Hidden sea creatures', ['CLAMP', 'SEALANT', 'SQUIDGY', 'CODE'], 'CLAM, SEAL, SQUID, COD.']),
  // GALAH (bird, slang, and hidden in GALAHAD); JET (band); TRADIE.
  P(['At a Bunnings sizzle', ['SAUSAGE', 'ONION', 'SAUCE', 'BREAD']],
    ['Aussie music, one word', ['KYLIE', 'SIA', 'JET', 'INXS']],
    ['Aussie types', ['BOGAN', 'LARRIKIN', 'TRADIE', 'POLLIE']],
    ['Hidden Aussie animals', ['BROOM', 'EMULSION', 'CROCHET', 'GALAHAD'], 'ROO, EMU, CROC, GALAH.']),
];

export const EXPERT = [
  // Decoy: animals (BEAR, ELEPHANT, MARSUPIAL). BEAR also makes BEARISH, but the body-part group needs it.
  P(['Hidden planets', ['HEARTH', 'MARSUPIAL', 'PLUTOCRAT', 'SATURNINE'], 'EARTH, MARS, PLUTO, SATURN. Pluto still counts here.'],
    ['Add ISH', ['RAD', 'POL', 'LAV', 'VAN'], 'Radish, polish, lavish, vanish.'],
    ['Have trunks', ['ELEPHANT', 'TREE', 'CAR', 'SWIMMER']],
    ['Drop the first letter for a body part', ['BLIP', 'WHIP', 'BEAR', 'FARM'], 'Lip, hip, ear, arm.']),
  // Decoys: MILE (unit, and an anagram of LIME); GNOME (garden, and a silent first letter).
  P(['Old units of length', ['LEAGUE', 'FATHOM', 'FURLONG', 'CUBIT']],
    ['GARDEN ___', ['HOSE', 'PARTY', 'SHED', 'PATH']],
    ['Silent first letter', ['GNOME', 'PSALM', 'KNEAD', 'WRIST']],
    ['Anagrams of fruit', ['REAP', 'MILE', 'LUMP', 'AMONG'], 'Pear, lime, plum, mango.']),
  // Decoys: EXCEL (app, and sounds like XL); ENVY (sin, and sounds like NV); SLOTH (sin, and an animal).
  P(['Microsoft apps', ['WORD', 'TEAMS', 'OUTLOOK', 'EDGE']],
    ['Deadly sins', ['PRIDE', 'GREED', 'SLOTH', 'WRATH']],
    ['Animals that are verbs', ['BADGER', 'FERRET', 'HOUND', 'DUCK']],
    ['Sound like two letters', ['ENVY', 'EXCEL', 'ESSAY', 'ICY'], 'NV, XL, SA, IC.']),
  // Decoy: music words (BAR, SCALE, REST, FLAT, NATURAL); SCALE is a fish part, BAR is in a pub.
  P(['In a pub', ['TAP', 'KEG', 'SCHOONER', 'JUKEBOX']],
    ['Parts of a fish', ['FIN', 'GILL', 'TAIL', 'SCALE']],
    ['Music terms', ['FLAT', 'NATURAL', 'BAR', 'REST']],
    ['Hidden instruments', ['HOBOES', 'SHARPEN', 'ABSOLUTE', 'CONUNDRUM'], 'OBOE, HARP, LUTE, DRUM.']),
  // Decoys: BAT (cricket, ___MAN), IRON (golf, ___MAN), ANT (insect, ___MAN), FIRE (___FLY, and things you start).
  P(['Golf clubs', ['DRIVER', 'PUTTER', 'WEDGE', 'WOOD']],
    ['On a cricket pitch', ['STUMPS', 'BAILS', 'CREASE', 'WICKET']],
    ['___FLY', ['DRAGON', 'BUTTER', 'FIRE', 'HORSE']],
    ['___MAN, a superhero', ['BAT', 'AQUA', 'ANT', 'IRON'], 'Batman, Aquaman, Ant-Man, Iron Man.']),
  // Decoy: add an S for a new word. WORD, LICE, HOVEL and NAIL do; so do PIN (spin) and CAMP (scamp),
  // but ___BALL needs PIN and the pitch group needs CAMP. NAIL has a head too, but heads already has four.
  P(['Things with a head', ['COIN', 'LETTUCE', 'BEER', 'HAMMER']],
    ['Things you pitch', ['TENT', 'IDEA', 'STORY', 'CAMP']],
    ['___BALL', ['CURVE', 'SNOW', 'FIRE', 'PIN']],
    ['Add an S at the front', ['WORD', 'LICE', 'HOVEL', 'NAIL'], 'Sword, slice, shovel, snail.']),
];

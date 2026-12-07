/* ============================================================
   links.js — the puzzle bank for Links.

   Sixteen words, four hidden groups of four. Level 1 is the most
   direct group, level 4 the sneakiest (hidden words, anagrams, word
   before or after). Every puzzle has at least one red herring: a word
   that looks like it belongs to two groups, where only one way of
   splitting the sixteen works.

   Written by hand and checked: each word appears once per puzzle, and
   the herrings are noted so the logic can be rechecked. More come from
   the AI on demand (core/links-ai.js), through the same validator.
   ============================================================ */

const P = (...groups) => ({ groups: groups.map(([name, words], i) => ({ name, level: i + 1, words })) });

export const PUZZLES = [
  // herring: LIME (green or citrus; greens already have four)
  P(['Citrus fruit', ['LEMON', 'LIME', 'ORANGE', 'GRAPEFRUIT']],
    ['Shades of green', ['OLIVE', 'JADE', 'EMERALD', 'MINT']],
    ['Sydney streets', ['GEORGE', 'PITT', 'OXFORD', 'KING']],
    ['Hidden animals', ['BEARD', 'SCOWL', 'PLANT', 'THEN']]),
  // herring: POKER (face), BRIDGE
  P(['Card games', ['POKER', 'SNAP', 'RUMMY', 'BRIDGE']],
    ['Coffee orders', ['LATTE', 'MOCHA', 'MACCHIATO', 'CORTADO']],
    ['Golf scores', ['EAGLE', 'BIRDIE', 'PAR', 'BOGEY']],
    ['Things you crack', ['CODE', 'SMILE', 'JOKE', 'KNUCKLES']]),
  // herring: GALAH (bird or insult), MAGPIE (AFL)
  P(['Sydney beaches', ['BONDI', 'MANLY', 'COOGEE', 'CRONULLA']],
    ['Aussie birds', ['GALAH', 'KOOKABURRA', 'MAGPIE', 'CASSOWARY']],
    ['Aussie shortenings', ['ARVO', 'SERVO', 'MOZZIE', 'BREKKIE']],
    ['Cricket fielding positions', ['SLIP', 'GULLY', 'POINT', 'COVER']]),
  // herring: MARS (planet or bar), GALAXY (space or bar)
  P(['Planets', ['VENUS', 'SATURN', 'MERCURY', 'MARS']],
    ['Chocolate bars', ['TWIRL', 'PICNIC', 'CRUNCHIE', 'GALAXY']],
    ['Ford models', ['FALCON', 'FOCUS', 'RANGER', 'MUSTANG']],
    ['___CAKE', ['CUP', 'PAN', 'CHEESE', 'SPONGE']]),
  // herring: CURL (exercise or hair), PLANK
  P(['Gym exercises', ['SQUAT', 'LUNGE', 'PLANK', 'CURL']],
    ['Muscle groups, for short', ['LATS', 'DELTS', 'GLUTES', 'QUADS']],
    ['Yoga class kit', ['MAT', 'BLOCK', 'STRAP', 'BOLSTER']],
    ['___ press', ['BENCH', 'LEG', 'FRENCH', 'MILITARY']]),
  // herring: PRESTO (tempo or magic word)
  P(['Instruments', ['PIANO', 'VIOLIN', 'CELLO', 'FLUTE']],
    ['Tempo markings', ['ALLEGRO', 'ADAGIO', 'LARGO', 'PRESTO']],
    ['Magic words', ['ABRACADABRA', 'ALAKAZAM', 'SHAZAM', 'SESAME']],
    ['Hidden body parts', ['SHIPMENT', 'CHAIRMAN', 'SHINDIG', 'EARNEST']]),
  // herring: BOXER (dog or undies)
  P(['Dog breeds', ['BOXER', 'POODLE', 'BEAGLE', 'KELPIE']],
    ['Beach gear, Aussie style', ['THONGS', 'BOARDIES', 'RASHIE', 'SPEEDOS']],
    ['___NUT', ['PEA', 'DOUGH', 'BUTTER', 'CHEST']],
    ['Add a silent K', ['NOW', 'NIGHT', 'NIT', 'NOT']]),
  // herrings: FETA, HALLOUMI and ORZO are all at home in a Greek kitchen
  P(['Pasta shapes', ['PENNE', 'FUSILLI', 'ORZO', 'RIGATONI']],
    ['Cheeses', ['BRIE', 'FETA', 'HALLOUMI', 'GOUDA']],
    ['Greek dishes', ['SOUVLAKI', 'MOUSSAKA', 'SPANAKOPITA', 'TZATZIKI']],
    ['___BREAD', ['SHORT', 'GINGER', 'CORN', 'BANANA']]),
  // herrings: HAIL (weather or greeting), HURRICANE (weather or has an eye)
  P(['Weather', ['HAIL', 'SLEET', 'FOG', 'DRIZZLE']],
    ['___STORM', ['BRAIN', 'THUNDER', 'SNOW', 'DUST']],
    ['Hello', ['HOWDY', 'HIYA', 'HEY', 'AHOY']],
    ['Things with an eye', ['NEEDLE', 'POTATO', 'PEACOCK', 'HURRICANE']]),
  // herring: RIVER (poker or water), CASH
  P(['Currencies', ['DOLLAR', 'EURO', 'YEN', 'PESO']],
    ['In your wallet', ['CARD', 'CASH', 'RECEIPT', 'LICENCE']],
    ['Poker terms', ['BLUFF', 'RIVER', 'FLOP', 'ANTE']],
    ['Hidden numbers', ['OFTEN', 'WEIGHT', 'CANINE', 'PHONE']]),
  // herring: SALMON (fish or pink)
  P(['Fish you would eat', ['SNAPPER', 'BARRAMUNDI', 'FLATHEAD', 'SALMON']],
    ['Shades of pink', ['CORAL', 'ROSE', 'BLUSH', 'FUCHSIA']],
    ['Cartoon dogs', ['SNOOPY', 'SCOOBY', 'PLUTO', 'BLUEY']],
    ['___FISH', ['STAR', 'SWORD', 'JELLY', 'CAT']]),
  // herrings: BAY (water or leaf), NAVY
  P(['Bodies of water', ['LAKE', 'RIVER', 'LAGOON', 'COVE']],
    ['Shades of blue', ['NAVY', 'TEAL', 'COBALT', 'AZURE']],
    ['___ LEAF', ['BAY', 'FIG', 'GOLD', 'TEA']],
    ['Anagrams of body parts', ['BELOW', 'EARTH', 'ONES', 'RAM']]),
  // herrings: HAMLET (play or village), TOWN (___SHIP)
  P(['Shakespeare plays', ['MACBETH', 'OTHELLO', 'TEMPEST', 'LEAR']],
    ['Places, smallest to biggest', ['HAMLET', 'VILLAGE', 'TOWN', 'CITY']],
    ['Board games', ['CHESS', 'RISK', 'CLUE', 'MONOPOLY']],
    ['___SHIP', ['FRIEND', 'HARD', 'CHAMPION', 'LEADER']]),
  // herrings: PYTHON (snake or code), SWIFT (code or bird)
  P(['Kitchen utensils', ['WHISK', 'LADLE', 'SPATULA', 'TONGS']],
    ['Snakes', ['PYTHON', 'COBRA', 'VIPER', 'ADDER']],
    ['Programming languages', ['RUST', 'SWIFT', 'JAVA', 'RUBY']],
    ['Things you cast', ['SPELL', 'VOTE', 'NET', 'SHADOW']]),
  // herrings: PUMA and JAGUAR (cats, or brands)
  P(['Star signs', ['LEO', 'LIBRA', 'TAURUS', 'ARIES']],
    ['Big cats', ['LION', 'PUMA', 'JAGUAR', 'LYNX']],
    ['Sportswear brands', ['ASICS', 'NIKE', 'FILA', 'REEBOK']],
    ['Greek letters', ['ALPHA', 'BETA', 'DELTA', 'SIGMA']]),
  // herrings: TANGO and FOXTROT (dance or phonetic alphabet), SALSA (dance or dip)
  P(['Dances', ['TANGO', 'SALSA', 'WALTZ', 'FOXTROT']],
    ['Phonetic alphabet', ['BRAVO', 'ECHO', 'HOTEL', 'KILO']],
    ['Dips', ['HUMMUS', 'GUACAMOLE', 'AIOLI', 'PESTO']],
    ['Palindromes', ['LEVEL', 'RADAR', 'KAYAK', 'CIVIC']]),
  // herring: SAW (tool, ___FISH, has teeth)
  P(['Tools', ['HAMMER', 'DRILL', 'CHISEL', 'SPANNER']],
    ['Sewing kit', ['NEEDLE', 'THREAD', 'THIMBLE', 'PIN']],
    ['___FISH', ['SAW', 'LION', 'CLOWN', 'GOLD']],
    ['Things with teeth', ['COMB', 'ZIP', 'GEAR', 'RAKE']]),
  // herrings: VIOLET (rainbow or name), ROSE (name or wine)
  P(['Colours of the rainbow', ['RED', 'ORANGE', 'INDIGO', 'VIOLET']],
    ['Girls’ names that are plants', ['ROSE', 'IVY', 'DAISY', 'HOLLY']],
    ['Wines', ['SHIRAZ', 'MERLOT', 'RIESLING', 'MALBEC']],
    ['Things you roll', ['DICE', 'EYES', 'SUSHI', 'CREDITS']]),
  // herrings: DARWIN (city or scientist), TESLA (scientist or car)
  P(['Australian capitals', ['PERTH', 'DARWIN', 'HOBART', 'ADELAIDE']],
    ['Scientists', ['NEWTON', 'CURIE', 'EINSTEIN', 'TESLA']],
    ['Car brands', ['HOLDEN', 'MAZDA', 'SUBARU', 'KIA']],
    ['___MINT', ['PEPPER', 'SPEAR', 'ROYAL', 'POLO']]),
  // herring: UNO (number or card game), CIAO
  P(['Spanish numbers', ['UNO', 'DOS', 'TRES', 'CUATRO']],
    ['Ways to say goodbye', ['ADIOS', 'CIAO', 'TATA', 'CHEERIO']],
    ['Spanish food', ['TAPAS', 'PAELLA', 'CHURROS', 'GAZPACHO']],
    ['Spanish words English kept', ['SIESTA', 'FIESTA', 'PATIO', 'MACHO']]),
  // herring: CRANE (wading bird or on a building site)
  P(['Wading birds', ['CRANE', 'HERON', 'STORK', 'IBIS']],
    ['On a building site', ['DIGGER', 'SCAFFOLD', 'HARD HAT', 'CEMENT']],
    ['Male animals', ['DRAKE', 'GANDER', 'STAG', 'RAM']],
    ['Hidden birds', ['CROWD', 'SWANKY', 'WRENCH', 'BOWL']]),
  // herrings: SHARK (Cronulla or fish), PANTHER, STORM
  P(['NRL teams, singular', ['SHARK', 'ROOSTER', 'RABBITOH', 'PANTHER']],
    ['Sea creatures', ['OCTOPUS', 'SQUID', 'URCHIN', 'CRAYFISH']],
    ['Marvel heroes, one word', ['HULK', 'THOR', 'STORM', 'ROGUE']],
    ['___BALL', ['FOOT', 'BASKET', 'NET', 'SNOW']]),
  // herring: COFFEE (dessert flavour, or ___ TABLE)
  P(['Desserts', ['PAVLOVA', 'LAMINGTON', 'TIRAMISU', 'TRIFLE']],
    ['Aussie biscuits', ['TIM TAM', 'ANZAC', 'MONTE CARLO', 'SAO']],
    ['___ TABLE', ['TIME', 'COFFEE', 'TURN', 'PERIODIC']],
    ['Hidden drinks', ['STEAM', 'GRUMPY', 'WHALE', 'SPORTY']]),
  // herring: BOND (renting, or James Bond, who is not an actor)
  P(['Things that go flat', ['TYRE', 'BATTERY', 'BEER', 'NOTE']],
    ['Renting words', ['BOND', 'LEASE', 'RENT', 'INSPECTION']],
    ['James Bond actors', ['CONNERY', 'MOORE', 'CRAIG', 'DALTON']],
    ['Hidden fruit', ['FIGURE', 'PEARL', 'DATELINE', 'PLUMBER']]),
];

/** Today's puzzle: walk the bank day by day from a fixed start, so it is the same puzzle all day. */
export const START = Date.UTC(2026, 11, 1);
export function dailyIndex(dayKey){
  const [y, m, d] = String(dayKey).split('-').map(Number);
  const n = Math.floor((Date.UTC(y, m - 1, d) - START) / 864e5);
  return ((n % PUZZLES.length) + PUZZLES.length) % PUZZLES.length;
}
export const dailyNumber = dayKey => {
  const [y, m, d] = String(dayKey).split('-').map(Number);
  return Math.floor((Date.UTC(y, m - 1, d) - START) / 864e5) + 1;
};

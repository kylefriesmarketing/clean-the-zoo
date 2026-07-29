// ============================================================================
// CLEAN THE ZOO! — data.js
// All content & tuning lives here (per the design brief: adding a species
// should require data, not new code). Roster is the authoritative launch
// target from the brief: exactly 120 animal types, 1,500 collectibles.
// ============================================================================

// --- World layout (px) ------------------------------------------------------
export const WORLD = { w: 3000, h: 3000 };
export const FIELD = { x: 1500, y: 1460, r: 700 };          // central disaster area
export const SPAWN_POINT = { x: 1500, y: 2330 };            // zoo entrance

// Habitat placement follows the brief's map table:
//   Top: Aquarium, Reptile House | Left: Outback, Jungle
//   Right: Savanna, Arctic, Farm | Bottom: Butterfly House, Entrance Pond, Forest
// gate = side of the habitat that opens toward the central field.
export const HABITATS = {
  aquarium:  { name: 'Aquarium',        emoji: '\u{1F420}', rect: { x: 380,  y: 120,  w: 700, h: 520 }, gate: 'S',
               floor: '#1d4e6e', pen: '#2a7fae', penEdge: '#7fd4ff', label: '#dff4ff', style: 'tank' },
  reptile:   { name: 'Reptile House',   emoji: '\u{1F98E}', rect: { x: 1920, y: 120,  w: 700, h: 520 }, gate: 'S',
               floor: '#5c4a33', pen: '#8a6f42', penEdge: '#e8c87a', label: '#ffedc4', style: 'terrarium' },
  outback:   { name: 'Outback',         emoji: '\u{1F998}', rect: { x: 120,  y: 700,  w: 520, h: 700 }, gate: 'E',
               floor: '#8a4a2a', pen: '#a35f34', penEdge: '#f0a06a', label: '#ffe0c4', style: 'dust' },
  jungle:    { name: 'Jungle',          emoji: '\u{1F334}', rect: { x: 120,  y: 1620, w: 520, h: 700 }, gate: 'E',
               floor: '#1e4a26', pen: '#2c6534', penEdge: '#7fd48a', label: '#dcffe0', style: 'leaf' },
  savanna:   { name: 'Savanna',         emoji: '\u{1F981}', rect: { x: 2360, y: 700,  w: 520, h: 520 }, gate: 'W',
               floor: '#9a7c33', pen: '#b3963f', penEdge: '#f0d47a', label: '#fff4cc', style: 'grass' },
  arctic:    { name: 'Arctic',          emoji: '❄️', rect: { x: 2360, y: 1290, w: 520, h: 520 }, gate: 'W',
               floor: '#9fb8cc', pen: '#c2d6e6', penEdge: '#ffffff', label: '#eef8ff', style: 'ice' },
  farm:      { name: 'Farm',            emoji: '\u{1F69C}', rect: { x: 2360, y: 1880, w: 520, h: 520 }, gate: 'W',
               floor: '#7a6238', pen: '#96793f', penEdge: '#e8cf8a', label: '#fff2cf', style: 'hay' },
  butterfly: { name: 'Butterfly House', emoji: '\u{1F98B}', rect: { x: 500,  y: 2400, w: 700, h: 480 }, gate: 'N',
               floor: '#5c3a63', pen: '#7a4f85', penEdge: '#e8a7f0', label: '#fbe4ff', style: 'flower' },
  pond:      { name: 'Entrance Pond',   emoji: '\u{1FAB7}', rect: { x: 1290, y: 2480, w: 430, h: 400 }, gate: 'N',
               floor: '#2a5e56', pen: '#377d6e', penEdge: '#8ae8c8', label: '#dcfff2', style: 'lily' },
  forest:    { name: 'Forest',          emoji: '\u{1F332}', rect: { x: 1810, y: 2400, w: 500, h: 480 }, gate: 'N',
               floor: '#33502a', pen: '#476b38', penEdge: '#a3d97f', label: '#eaffdc', style: 'moss' },
};

// --- The roster (authoritative; totals verified 120 types / 1500 pieces) ----
// [key, display name, quantity, emoji, tint]
export const SPECIES = [
  // Aquarium — 15 types, 210 collectibles
  ['clownfish',   'Clownfish',           18, '\u{1F420}', '#ff8a3d', 'aquarium'],
  ['bluetang',    'Blue Tang',           16, '\u{1F41F}', '#3d7bff', 'aquarium'],
  ['angelfish',   'Angelfish',           15, '\u{1F420}', '#ffd23d', 'aquarium'],
  ['puffer',      'Pufferfish',          14, '\u{1F421}', '#d9c36a', 'aquarium'],
  ['seahorse',    'Seahorse',            16, '\u{1F434}', '#4dd0c4', 'aquarium'],
  ['jelly',       'Jellyfish',           18, '\u{1FABC}', '#c48aff', 'aquarium'],
  ['stingray',    'Stingray',            10, '\u{1F41F}', '#8899aa', 'aquarium'],
  ['reefshark',   'Reef Shark',           8, '\u{1F988}', '#6c86a0', 'aquarium'],
  ['octopus',     'Octopus',              8, '\u{1F419}', '#b06ae0', 'aquarium'],
  ['hermit',      'Hermit Crab',         18, '\u{1F980}', '#e0855a', 'aquarium'],
  ['lobster',     'Lobster',             12, '\u{1F99E}', '#d04a3a', 'aquarium'],
  ['seaturtle',   'Sea Turtle',          10, '\u{1F422}', '#3aa876', 'aquarium'],
  ['moray',       'Moray Eel',           12, '\u{1F40D}', '#57a08c', 'aquarium'],
  ['starfish',    'Starfish',            20, '⭐',    '#ffb03d', 'aquarium'],
  ['axolotl',     'Axolotl',             15, '\u{1F98E}', '#ff9ec4', 'aquarium'],
  // Reptile House — 13 types, 160
  ['ballpython',  'Ball Python',         14, '\u{1F40D}', '#a9825a', 'reptile'],
  ['cornsnake',   'Corn Snake',          14, '\u{1F40D}', '#e0703a', 'reptile'],
  ['kingcobra',   'King Cobra',           9, '\u{1F40D}', '#55606e', 'reptile'],
  ['anaconda',    'Green Anaconda',       7, '\u{1F40D}', '#4e7d3a', 'reptile'],
  ['chameleon',   'Panther Chameleon',   14, '\u{1F98E}', '#40c48a', 'reptile'],
  ['gecko',       'Leopard Gecko',       16, '\u{1F98E}', '#f0c04a', 'reptile'],
  ['iguana',      'Green Iguana',        13, '\u{1F98E}', '#62a83e', 'reptile'],
  ['beardie',     'Bearded Dragon',      14, '\u{1F98E}', '#c9a06a', 'reptile'],
  ['treefrog',    'Red-Eyed Tree Frog',  16, '\u{1F438}', '#e04a4a', 'reptile'],
  ['dartfrog',    'Poison Dart Frog',    16, '\u{1F438}', '#3a6ae0', 'reptile'],
  ['tortoise',    'Aldabra Tortoise',     8, '\u{1F422}', '#8a7a4a', 'reptile'],
  ['alligator',   'American Alligator',   9, '\u{1F40A}', '#57703e', 'reptile'],
  ['komodo',      'Komodo Dragon',       10, '\u{1F98E}', '#7a7568', 'reptile'],
  // Outback — 10 types, 120
  ['kangaroo',    'Red Kangaroo',        14, '\u{1F998}', '#c96f3a', 'outback'],
  ['koala',       'Koala',               12, '\u{1F428}', '#9aa0a8', 'outback'],
  ['wombat',      'Wombat',              12, '\u{1F9A1}', '#8a6f52', 'outback'],
  ['emu',         'Emu',                 12, '\u{1F426}', '#7a6a55', 'outback'],
  ['dingo',       'Dingo',               12, '\u{1F415}', '#d1a05a', 'outback'],
  ['tazdevil',    'Tasmanian Devil',     12, '\u{1F608}', '#4a4a55', 'outback'],
  ['platypus',    'Platypus',            12, '\u{1F986}', '#7a5c40', 'outback'],
  ['quokka',      'Quokka',              16, '\u{1F439}', '#c9a06a', 'outback'],
  ['kookaburra',  'Kookaburra',          10, '\u{1F426}', '#5a7d9a', 'outback'],
  ['sugarglider', 'Sugar Glider',         8, '\u{1F43F}️', '#8f9aa8', 'outback'],
  // Jungle — 14 types, 175
  ['tiger',       'Bengal Tiger',        10, '\u{1F42F}', '#f0903a', 'jungle'],
  ['jaguar',      'Jaguar',              10, '\u{1F406}', '#d9a03a', 'jungle'],
  ['gorilla',     'Gorilla',             10, '\u{1F98D}', '#555a62', 'jungle'],
  ['chimp',       'Chimpanzee',          14, '\u{1F435}', '#8a6a4a', 'jungle'],
  ['orangutan',   'Orangutan',           10, '\u{1F9A7}', '#d06a2a', 'jungle'],
  ['capuchin',    'Capuchin Monkey',     18, '\u{1F412}', '#b08a5a', 'jungle'],
  ['lemur',       'Ring-Tailed Lemur',   16, '\u{1F412}', '#9a9aa8', 'jungle'],
  ['sloth',       'Sloth',               12, '\u{1F9A5}', '#a8926a', 'jungle'],
  ['tapir',       'Tapir',               12, '\u{1F417}', '#55505a', 'jungle'],
  ['toucan',      'Toucan',              18, '\u{1F99C}', '#2a2f38', 'jungle'],
  ['macaw',       'Macaw',               18, '\u{1F99C}', '#e03a3a', 'jungle'],
  ['okapi',       'Okapi',               10, '\u{1F993}', '#6a4a3a', 'jungle'],
  ['anteater',    'Anteater',            12, '\u{1F9A1}', '#b0885a', 'jungle'],
  ['leafant',     'Leafcutter Ant',       5, '\u{1F41C}', '#7d3a2a', 'jungle'],
  // Savanna — 14 types, 170
  ['lion',        'African Lion',        14, '\u{1F981}', '#e0a03a', 'savanna'],
  ['zebra',       'Plains Zebra',        18, '\u{1F993}', '#e8e8f0', 'savanna'],
  ['giraffe',     'Giraffe',             10, '\u{1F992}', '#f0c05a', 'savanna'],
  ['elephant',    'African Elephant',    10, '\u{1F418}', '#98a0aa', 'savanna'],
  ['rhino',       'White Rhinoceros',     8, '\u{1F98F}', '#a8a8b0', 'savanna'],
  ['hippo',       'Hippopotamus',         8, '\u{1F99B}', '#9a7a9a', 'savanna'],
  ['cheetah',     'Cheetah',             10, '\u{1F406}', '#f0c03a', 'savanna'],
  ['hyena',       'Spotted Hyena',       12, '\u{1F43A}', '#b09a6a', 'savanna'],
  ['gazelle',     'Thomson Gazelle',     18, '\u{1F98C}', '#d9b06a', 'savanna'],
  ['ostrich',     'Ostrich',             14, '\u{1F9A4}', '#4a4a52', 'savanna'],
  ['warthog',     'Warthog',             14, '\u{1F417}', '#8a7060', 'savanna'],
  ['meerkat',     'Meerkat',             20, '\u{1F9A6}', '#d9b58a', 'savanna'],
  ['buffalo',     'African Buffalo',      8, '\u{1F403}', '#55483e', 'savanna'],
  ['fennec',      'Fennec Fox',           6, '\u{1F98A}', '#f0d0a0', 'savanna'],
  // Arctic — 10 types, 120
  ['emperor',     'Emperor Penguin',     20, '\u{1F427}', '#2f3a4a', 'arctic'],
  ['rockhopper',  'Rockhopper Penguin',  18, '\u{1F427}', '#f0d54a', 'arctic'],
  ['polarbear',   'Polar Bear',           8, '\u{1F43B}‍❄️', '#eef2f8', 'arctic'],
  ['arcticfox',   'Arctic Fox',          12, '\u{1F98A}', '#e8ecf4', 'arctic'],
  ['harpseal',    'Harp Seal',           16, '\u{1F9AD}', '#c8ccd4', 'arctic'],
  ['walrus',      'Walrus',               8, '\u{1F9AD}', '#a07a5a', 'arctic'],
  ['reindeer',    'Reindeer',            12, '\u{1F98C}', '#8a6f52', 'arctic'],
  ['snowyowl',    'Snowy Owl',           14, '\u{1F989}', '#f0f2f8', 'arctic'],
  ['muskox',      'Musk Ox',              6, '\u{1F402}', '#6a5a48', 'arctic'],
  ['arctichare',  'Arctic Hare',          6, '\u{1F407}', '#f4f6fa', 'arctic'],
  // Farm — 15 types, 190
  ['holstein',    'Holstein Cow',        14, '\u{1F404}', '#5a606e', 'farm'],
  ['highland',    'Highland Cow',        10, '\u{1F402}', '#c96f2a', 'farm'],
  ['pig',         'Pink Pig',            16, '\u{1F416}', '#f0a0b8', 'farm'],
  ['sheep',       'Merino Sheep',        14, '\u{1F411}', '#eee8da', 'farm'],
  ['goat',        'Alpine Goat',         14, '\u{1F410}', '#b8a88a', 'farm'],
  ['horse',       'Horse',               10, '\u{1F434}', '#8a5f3a', 'farm'],
  ['donkey',      'Donkey',              10, '\u{1FACF}', '#8a8590', 'farm'],
  ['llama',       'Llama',               10, '\u{1F999}', '#c9a97a', 'farm'],
  ['chicken',     'Chicken',             20, '\u{1F414}', '#e8b83a', 'farm'],
  ['duck',        'Duck',                16, '\u{1F986}', '#f0ead0', 'farm'],
  ['turkey',      'Turkey',              12, '\u{1F983}', '#8a4a3a', 'farm'],
  ['farmrabbit',  'Farm Rabbit',         18, '\u{1F407}', '#c9b59a', 'farm'],
  ['goose',       'Goose',               10, '\u{1FABF}', '#eef0e8', 'farm'],
  ['alpaca',      'Alpaca',               8, '\u{1F999}', '#f0e8da', 'farm'],
  ['barncat',     'Barn Cat',             8, '\u{1F408}', '#d9903a', 'farm'],
  // Butterfly House — 12 types, 144 (every butterfly gets its own flower section)
  ['monarch',     'Monarch',             12, '\u{1F98B}', '#ff8a1f', 'butterfly'],
  ['bluemorpho',  'Blue Morpho',         12, '\u{1F98B}', '#2f7dff', 'butterfly'],
  ['swallowtail', 'Swallowtail',         12, '\u{1F98B}', '#f0d02a', 'butterfly'],
  ['paintedlady', 'Painted Lady',        12, '\u{1F98B}', '#e88aa8', 'butterfly'],
  ['glasswing',   'Glasswing',           12, '\u{1F98B}', '#dfe8f0', 'butterfly'],
  ['zebralong',   'Zebra Longwing',      12, '\u{1F98B}', '#3a3f45', 'butterfly'],
  ['peacockb',    'Peacock',             12, '\u{1F98B}', '#7a4ae0', 'butterfly'],
  ['redadmiral',  'Red Admiral',         12, '\u{1F98B}', '#d93a3a', 'butterfly'],
  ['viceroy',     'Viceroy',             12, '\u{1F98B}', '#c96a1f', 'butterfly'],
  ['sulphur',     'Orange Sulphur',      12, '\u{1F98B}', '#ffb52a', 'butterfly'],
  ['purpleemp',   'Purple Emperor',      12, '\u{1F98B}', '#9a5ae0', 'butterfly'],
  ['moonbfly',    'Moon Butterfly',      12, '\u{1F98B}', '#b8e8c8', 'butterfly'],
  // Forest — 12 types, 150
  ['deer',        'White-Tailed Deer',   16, '\u{1F98C}', '#a8825a', 'forest'],
  ['redfox',      'Red Fox',             14, '\u{1F98A}', '#e0662a', 'forest'],
  ['blackbear',   'Black Bear',          10, '\u{1F43B}', '#3f3a38', 'forest'],
  ['graywolf',    'Gray Wolf',           10, '\u{1F43A}', '#8a8f98', 'forest'],
  ['raccoon',     'Raccoon',             16, '\u{1F99D}', '#6f6a72', 'forest'],
  ['squirrel',    'Squirrel',            20, '\u{1F43F}️', '#c9773a', 'forest'],
  ['forestrabbit','Forest Rabbit',       20, '\u{1F407}', '#a89078', 'forest'],
  ['ghowl',       'Great Horned Owl',    10, '\u{1F989}', '#8a6f4a', 'forest'],
  ['moose',       'Moose',                8, '\u{1FACE}', '#5f4a38', 'forest'],
  ['beaver',      'Beaver',              10, '\u{1F9AB}', '#8a5f3a', 'forest'],
  ['skunk',       'Skunk',                8, '\u{1F9A8}', '#2f2a30', 'forest'],
  ['hedgehog',    'Hedgehog',             8, '\u{1F994}', '#b09060', 'forest'],
  // Entrance Pond — 5 types, 61
  ['mallard',     'Mallard Duck',        15, '\u{1F986}', '#3a7d4a', 'pond'],
  ['swan',        'Swan',                 8, '\u{1F9A2}', '#f2f4f8', 'pond'],
  ['pondturtle',  'Pond Turtle',         14, '\u{1F422}', '#6a8a3a', 'pond'],
  ['bullfrog',    'Bullfrog',            14, '\u{1F438}', '#4a7d2a', 'pond'],
  ['koi',         'Koi Fish',            10, '\u{1F41F}', '#f07a3a', 'pond'],
];

// Newer / ZWJ emoji that may be missing on some systems → safe fallbacks.
// (Checked at boot by pixel-sampling; see emojiSupport() in main.js.)
export const EMOJI_FALLBACK = {
  '\u{1FABC}': '\u{1F390}',                 // jellyfish -> wind chime
  '\u{1FACF}': '\u{1F434}',                 // donkey -> horse face
  '\u{1FABF}': '\u{1F9A2}',                 // goose -> swan
  '\u{1FACE}': '\u{1F98C}',                 // moose -> deer
  '\u{1F43B}‍❄️': '\u{1F43B}', // polar bear -> bear
  '\u{1FAB7}': '\u{1F338}',                 // lotus (pond sign) -> blossom
  '\u{1F9AD}': '\u{1F42C}',                 // seal -> dolphin
  '\u{1F9A4}': '\u{1F426}',                 // dodo -> bird
  '\u{1F9AB}': '\u{1F400}',                 // beaver -> rat
  '\u{1F9A8}': '\u{1F43E}',                 // skunk -> paw prints
  '\u{1F9A1}': '\u{1F400}',                 // badger -> rat
};

// --- Economy (brief section 8; costs exposed as config, never hardcoded) ----
export const TIER_COSTS = [100, 350, 1000, 2500];
export const UPGRADES = {
  carry:    { name: 'Animal Carrier', icon: '\u{1F9FA}', max: 4,
              tiers: [1, 2, 3, 4, 5], costs: TIER_COSTS,
              desc: t => `Carry up to ${[1,2,3,4,5][t]} animals at once.` },
  whistle:  { name: 'Animal Whistle', icon: '\u{1FA88}', max: 4,
              tiers: [0, 56, 98, 140, 196], costs: TIER_COSTS,
              desc: t => t === 0 ? 'Off — walk right up to each animal.'
                    : `Nearby animals hop toward you (${[0,4,7,10,14][t]} stud radius).` },
  speed:    { name: 'Zookeeper Speed', icon: '\u{1F45F}', max: 4,
              tiers: [1, 1.10, 1.20, 1.30, 1.40], costs: TIER_COSTS,
              desc: t => t === 0 ? 'Base walking speed.' : `+${t * 10}% walking speed.` },
  wrangler: { name: 'Animal Wrangler', icon: '\u{1FA84}', max: 3,
              tiers: [0, 1, 2, 3], costs: [350, 1000, 2500],
              desc: t => ['Locked — place each animal by hand.',
                          'Auto-places the selected animal when you stand in its exact section.',
                          'Auto-places the selected animal near its section.',
                          'Auto-places ANY carried animal near its section.'][t] },
};

export const POINTS = { place: 10, species: 50, habitat: 250, zoo: 1000 };

export const PLAYER = { r: 15, speed: 225 };   // px, px/s (speed × upgrade tier)
export const REACH = 64;                        // pickup reach px
export const WRANGLER_PAD = 130;                // tier-2/3 assist radius around a pen

export const SAVE_KEY = 'ctz-save-v1';

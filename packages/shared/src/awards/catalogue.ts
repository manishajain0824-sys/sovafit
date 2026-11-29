/**
 * Sticker set 2 (docs/superpowers/specs/2026-11-28-sticker-set-2-design.md) adds 'milestone' (workout counts), 'pr'
 * (personal-best counts), 'first' (logger firsts and the Sova owl) and 'seasonal' (holiday windows).
 */
export type StickerKind = 'ladder' | 'rare' | 'drop' | 'landmark' | 'legend' | 'milestone' | 'pr' | 'first' | 'seasonal';

/** What unlocks a rare find (and most Legends): a count the client reaches over their whole history. */
export type RareRequirement =
  | { kind: 'workouts'; value: number }
  | { kind: 'streak'; value: number }
  | { kind: 'prs'; value: number }
  | { kind: 'volume'; value: number };

/**
 * What unlocks a Legend (docs/design/collection.md §6). The counts work like rare finds; the rest:
 *   comeback: a qualifying workout after at least `days` whole days with no completed workout (not the first ever);
 *   winter: `value` qualifying workouts in one winter (December to February, the client's local time);
 *   early / late: `value` qualifying workouts started before / from `hour` o'clock local time;
 *   prsInOneWorkout: personal bests on `value` different exercises in one workout;
 *   luck: a 1-in-`oneIn` chance on each qualifying workout, seeded by the log id.
 */
export type LegendRequirement =
  | RareRequirement
  | { kind: 'comeback'; days: number }
  | { kind: 'winter'; value: number }
  | { kind: 'early'; value: number; hour: number }
  | { kind: 'late'; value: number; hour: number }
  | { kind: 'prsInOneWorkout'; value: number }
  | { kind: 'luck'; oneIn: number };

/** 'light': sticker set 2's light animals, earned by completed sets when the volume reaches no animal (set2.ts). */
export type LadderTier = 'common' | 'exotic' | 'dino' | 'light';

export type StickerDef = {
  key: string;
  kind: StickerKind;
  name: string;
  weightKg?: number;
  /** Ladder only. 'dino': a dinosaur or other prehistoric animal (the Zoo book's Dinosaurs section). */
  tier?: LadderTier;
  requirement?: LegendRequirement;
  fact: string;
  /** Stands in for the art until the sticker's PNG is processed (scripts/process-stickers.ts). */
  emoji?: string;
  /** 2: sticker set 2, granted and shown only once stickerSet2On (app_config.sticker_set2_min_build). */
  set?: 2;
  /** Light animals: the completed sets a workout needs for it (set2.ts pickLightAnimal). */
  minSets?: number;
  /** A gold sticker (the Simurgh at the 750th workout, the Golden mammoth at the 75th personal best): drawn with the gold ring like a Legend. */
  gold?: boolean;
};

/** A sticker of set 2. Its art is in the apps since 2026-11-28; the emoji stays as the fallback, like the dinosaurs'. */
const S2 = (
  key: string,
  kind: StickerKind,
  name: string,
  emoji: string,
  fact: string,
  extra: Partial<StickerDef> = {},
): StickerDef => ({ key, kind, name, fact, emoji, set: 2, ...extra });

const L = (
  key: string,
  name: string,
  weightKg: number,
  tier: 'common' | 'exotic',
  fact: string,
): StickerDef => ({ key, kind: 'ladder', name, weightKg, tier, fact });

/** A dinosaur (or other prehistoric animal) on the weight ladder. */
const Dino = (key: string, name: string, weightKg: number, emoji: string, fact: string): StickerDef => ({
  key,
  kind: 'ladder',
  name,
  weightKg,
  tier: 'dino',
  fact,
  emoji,
});

const G = (key: string, name: string, requirement: LegendRequirement, emoji: string, fact: string): StickerDef => ({
  key,
  kind: 'legend',
  name,
  requirement,
  fact,
  emoji,
});

const R = (key: string, name: string, requirement: RareRequirement, fact: string): StickerDef => ({
  key,
  kind: 'rare',
  name,
  requirement,
  fact,
});

const D = (key: string, name: string, fact: string): StickerDef => ({ key, kind: 'drop', name, fact });
const M = (key: string, name: string, fact: string): StickerDef => ({ key, kind: 'landmark', name, fact });

/** The whole collection (docs/design/collection.md). Keys are the art file names in art/stickers/. */
export const STICKERS: readonly StickerDef[] = [
  // Weight ladder, ordered by weight.
  L('rabbit', 'Rabbit', 2, 'common', 'Rabbits can see almost all the way around them without turning their heads.'),
  L('cat', 'Cat', 4, 'common', "A cat's flexible spine and balancing tail help it land on all fours after a fall."),
  L('red-panda', 'Red panda', 5, 'exotic', 'Red pandas grip bamboo with a false thumb, which is really a modified wrist bone.'),
  L('koala', 'Koala', 9, 'exotic', 'Koalas may sleep 18 to 22 hours a day because eucalyptus leaves give them so little energy.'),
  L('corgi', 'Corgi', 12, 'common', 'Corgis were bred in Wales to herd cattle by nipping at their heels.'),
  L('emperor-penguin', 'Emperor penguin', 30, 'exotic', 'Emperor penguins dive deeper than any other bird, down to about 1,850 feet.'),
  L('golden-retriever', 'Golden retriever', 32, 'common', 'Golden retrievers were bred in 19th-century Scotland to fetch shot waterfowl.'),
  L('snow-leopard', 'Snow leopard', 45, 'exotic', 'Snow leopards can leap as far as 50 feet across mountain slopes.'),
  L('capybara', 'Capybara', 55, 'exotic', "Capybaras are the world's biggest rodent, and strong swimmers with partly webbed toes."),
  L('goat', 'Goat', 65, 'common', 'Goats are nimble climbers that can scale steep, rocky slopes.'),
  L('sheep', 'Sheep', 80, 'common', 'Sheep were among the first animals people domesticated, about 10,000 years ago.'),
  L('kangaroo', 'Kangaroo', 85, 'exotic', 'Kangaroos hop on powerful hind legs and use their tail as a fifth leg when moving slowly.'),
  L('giant-panda', 'Giant panda', 110, 'exotic', 'A giant panda eats 70 to 100 pounds of bamboo every day to get enough nutrients.'),
  L('pig', 'Pig', 150, 'common', "Pigs can't sweat much, so they roll in mud to cool down, not because they're dirty."),
  L('gorilla', 'Gorilla', 170, 'exotic', 'Gorillas are plant eaters, and leaves, stems and fruit fuel males that can reach 500 pounds.'),
  L('lion', 'Lion', 190, 'exotic', "A lion's roar can be heard from five miles away."),
  L('polar-bear', 'Polar bear', 450, 'exotic', 'Polar bears look white, but their skin is black, which helps absorb the sun\'s warmth.'),
  L('horse', 'Horse', 500, 'common', 'Horses can doze standing up thanks to a leg-locking system called the stay apparatus.'),
  L('moose', 'Moose', 550, 'exotic', 'Moose are strong swimmers that can paddle several miles and even dive fully underwater.'),
  L('cow', 'Cow', 700, 'common', "A cow's stomach has four compartments, and cows spend up to 8 hours a day chewing cud."),
  L('bison', 'Bison', 900, 'exotic', 'American bison can weigh over a ton, yet can run up to 40 miles per hour.'),
  L('walrus', 'Walrus', 1000, 'exotic', 'Walruses use their tusks to haul their enormous bodies out of freezing water.'),
  L('giraffe', 'Giraffe', 1200, 'exotic', 'Giraffes can sprint as fast as 35 miles per hour over short distances.'),
  L('hippo', 'Hippo', 1500, 'exotic', 'Hippos weigh up to 4.5 tons but can still run 22 miles per hour over short distances.'),
  L('rhino', 'Rhino', 2300, 'exotic', "A rhino's horn is made of keratin, the same protein as your fingernails."),
  L('elephant', 'Elephant', 4000, 'common', "An elephant's trunk has about 90,000 tiny muscle bundles, strong yet precise enough to grab small items."),
  L('orca', 'Orca', 6000, 'exotic', 'Orcas are the largest members of the dolphin family.'),
  L('whale-shark', 'Whale shark', 19000, 'exotic', 'Whale sharks are the biggest fish in the sea, yet they mainly eat tiny plankton.'),
  L('humpback-whale', 'Humpback whale', 30000, 'exotic', 'Humpback whales sing songs that carry far across the ocean and can last for hours.'),
  L('blue-whale', 'Blue whale', 150000, 'exotic', 'Blue whales are the largest animals known to have ever lived, up to 105 feet long.'),

  // Dinosaurs and other prehistoric animals on the weight ladder (product owner, 2026-11-24), ordered by weight.
  Dino('microraptor', 'Microraptor', 1, '🪶', 'Microraptor had feathered wings on its arms and legs, and its feathers were glossy black with a blue shine.'),
  Dino('compsognathus', 'Compsognathus', 3, '🦎', 'Compsognathus was about the size of a chicken, and it was one of the first nearly complete dinosaur skeletons ever found.'),
  Dino('velociraptor', 'Velociraptor', 15, '🦖', 'Real Velociraptors were about the size of a turkey and covered in feathers, much smaller than in the movies.'),
  Dino('pteranodon', 'Pteranodon', 25, '🪽', 'Pteranodon was a flying reptile, not a dinosaur, and its wings stretched up to about 7 metres from tip to tip.'),
  Dino('oviraptor', 'Oviraptor', 35, '🥚', "Oviraptor's name means 'egg thief', but fossils show its family sat on nests to keep their own eggs safe."),
  Dino('dilophosaurus', 'Dilophosaurus', 400, '🦖', 'Dilophosaurus had two thin crests on its head, and there is no evidence it had a neck frill or spat venom.'),
  Dino('pachycephalosaurus', 'Pachycephalosaurus', 450, '🦕', 'Pachycephalosaurus had a solid dome of bone on top of its head, up to about 23 centimetres thick.'),
  Dino('allosaurus', 'Allosaurus', 2000, '🦖', 'Allosaurus was a top hunter about 150 million years ago, long before T. rex was around.'),
  Dino('parasaurolophus', 'Parasaurolophus', 2500, '🦕', "Parasaurolophus's long, hollow head crest may have worked like a trumpet for deep, booming calls."),
  Dino('iguanodon', 'Iguanodon', 3000, '🦕', "Iguanodon had a spiky thumb, which early scientists mistakenly put on its nose like a horn."),
  Dino('stegosaurus', 'Stegosaurus', 5000, '🦕', 'Stegosaurus lived about 150 million years ago, so T. rex lived closer in time to us than to Stegosaurus.'),
  Dino('ankylosaurus', 'Ankylosaurus', 5500, '🦕', 'Ankylosaurus was covered in bony armour and could swing a heavy club of bone at the end of its tail.'),
  Dino('triceratops', 'Triceratops', 6000, '🦕', 'Triceratops had one of the biggest skulls of any land animal ever, over 2 metres long.'),
  Dino('woolly-mammoth', 'Woolly mammoth', 6500, '🦣', 'Woolly mammoths were not dinosaurs, and some lived on an Arctic island until about 4,000 years ago.'),
  Dino('spinosaurus', 'Spinosaurus', 7500, '🦖', 'Spinosaurus had a tall sail on its back and probably spent lots of time in rivers, catching fish.'),
  Dino('t-rex', 'T. rex', 8000, '🦖', 'T. rex had one of the strongest bites of any land animal ever, strong enough to crunch through bone.'),
  Dino('mosasaurus', 'Mosasaurus', 14000, '🐊', 'Mosasaurus was a giant sea reptile, not a dinosaur, and its closest living relatives are lizards and snakes.'),
  Dino('diplodocus', 'Diplodocus', 15000, '🦕', 'Diplodocus was about 26 metres long, and much of that length was its long, thin, whip-like tail.'),
  Dino('brachiosaurus', 'Brachiosaurus', 40000, '🦕', "Brachiosaurus's front legs were longer than its back legs, so it stood tall like a giraffe to reach treetops."),
  Dino('megalodon', 'Megalodon', 50000, '🦈', "Megalodon was a giant prehistoric shark with teeth up to 18 centimetres long, as big as a grown-up's hand."),
  Dino('argentinosaurus', 'Argentinosaurus', 70000, '🦕', 'Argentinosaurus is one of the biggest land animals ever found, and just one of its backbones measures about 1.6 metres.'),

  // Rare finds.
  R('axolotl', 'Axolotl', { kind: 'workouts', value: 10 }, 'Axolotls can regrow lost limbs, a skill scientists study closely.'),
  R('quokka', 'Quokka', { kind: 'streak', value: 4 }, 'Quokkas are small kangaroo relatives, and the best-known colony lives on fox-free Rottnest Island.'),
  R('fennec-fox', 'Fennec fox', { kind: 'prs', value: 5 }, 'The fennec is the world\'s smallest fox, with ears about 6 inches long.'),
  R('pangolin', 'Pangolin', { kind: 'workouts', value: 25 }, 'Pangolins are covered in scales made of keratin, and they roll into a ball when threatened.'),
  R('okapi', 'Okapi', { kind: 'streak', value: 12 }, "The giraffe is the okapi's only living relative."),
  R('snowy-owl', 'Snowy owl', { kind: 'prs', value: 25 }, 'A snowy owl can eat over 1,600 lemmings in a year.'),
  R('pink-fairy-armadillo', 'Pink fairy armadillo', { kind: 'volume', value: 100_000 }, 'The pink fairy armadillo is the smallest armadillo and lives in burrows in sandy ground.'),
  R('white-tiger', 'White tiger', { kind: 'workouts', value: 50 }, "White tigers aren't albino: a single gene change gives them pale coats, and they keep dark stripes."),
  R('golden-snub-nosed-monkey', 'Golden snub-nosed monkey', { kind: 'streak', value: 26 }, 'Golden snub-nosed monkeys live in cold mountain forests and move to lower slopes in winter.'),
  R('narwhal', 'Narwhal', { kind: 'volume', value: 1_000_000 }, "A narwhal's long spiral tusk is actually an overgrown tooth, up to 10 feet long."),

  // Ultra-rare drops.
  D('pink-river-dolphin', 'Pink river dolphin', 'Pink river dolphins can bend their necks up to 90 degrees to swim between flooded trees.'),
  D('kakapo', 'Kākāpō', "The kākāpō is the world's heaviest parrot, and it can't fly."),
  D('white-peacock', 'White peacock', 'White peacocks are a rare white colour form of the Indian peafowl, one of several genetic colour mutations.'),

  // Legends: the gold tier, for big milestones (product owner, 2026-11-24). Special moments first, then by group.
  G('phoenix', 'Phoenix', { kind: 'comeback', days: 14 }, '🔥', 'In Greek and Egyptian legend, the phoenix lives for hundreds of years, then is born again from its own ashes.'),
  G('yeti', 'Yeti', { kind: 'winter', value: 12 }, '❄️', 'In Himalayan folklore from Nepal and Tibet, the yeti is a shaggy snow creature said to leave giant footprints.'),
  G('baku', 'Baku', { kind: 'early', value: 10, hour: 7 }, '🌙', 'In Japanese folklore, the baku is a gentle creature that eats bad dreams so you can sleep peacefully.'),
  G('jackalope', 'Jackalope', { kind: 'late', value: 10, hour: 21 }, '🐇', "In American folklore from Wyoming, the jackalope is a rabbit with antlers that can copy cowboys' voices."),
  G('chimera', 'Chimera', { kind: 'prsInOneWorkout', value: 3 }, '🦁', 'In Greek mythology, the chimera was a fire-breathing mix of a lion, a goat and a serpent.'),
  G('minotaur', 'Minotaur', { kind: 'prs', value: 10 }, '🐂', 'In Greek mythology, the minotaur was half man, half bull, and lived in a giant maze called the Labyrinth.'),
  G('griffin', 'Griffin', { kind: 'prs', value: 50 }, '🦅', "In Greek and Persian legend, the griffin has an eagle's head and wings and a lion's body, and guards gold."),
  G('manticore', 'Manticore', { kind: 'prs', value: 100 }, '🦂', "In Persian legend, the manticore has a lion's body and a spiky tail, and its name means 'man-eater'."),
  G('selkie', 'Selkie', { kind: 'streak', value: 6 }, '🦭', 'In Scottish and Irish folklore, selkies are seals that can take off their skins and walk on land as people.'),
  G('kelpie', 'Kelpie', { kind: 'streak', value: 16 }, '🐴', 'In Scottish folklore, the kelpie is a shape-shifting water horse that lives in lochs and rivers.'),
  G('sphinx', 'Sphinx', { kind: 'streak', value: 39 }, '🏺', 'In Greek myth, the sphinx asked travellers a riddle, and in Egypt the Great Sphinx guards the pyramids.'),
  G('pegasus', 'Pegasus', { kind: 'streak', value: 52 }, '🪽', 'In Greek mythology, Pegasus was a white winged horse, and a group of stars in the night sky is named after him.'),
  G('centaur', 'Centaur', { kind: 'workouts', value: 75 }, '🏹', 'In Greek mythology, centaurs were half human, half horse, and the wise centaur Chiron taught many heroes.'),
  G('dragon', 'Dragon', { kind: 'workouts', value: 100 }, '🐉', 'In European legends, dragons guard treasure in caves, and a red dragon is on the flag of Wales.'),
  G('kitsune', 'Kitsune', { kind: 'workouts', value: 150 }, '🦊', 'In Japanese folklore, a kitsune grows a new tail every hundred years, until it has nine.'),
  G('qilin', 'Qilin', { kind: 'workouts', value: 200 }, '🐲', 'In Chinese legend, the qilin is a gentle hooved creature, and seeing one is said to bring good luck.'),
  G('hydra', 'Hydra', { kind: 'workouts', value: 300 }, '🐍', 'In Greek mythology, the hydra was a many-headed serpent that grew two new heads for each one cut off.'),
  G('cerberus', 'Cerberus', { kind: 'workouts', value: 500 }, '🐕', 'In Greek mythology, Cerberus was a three-headed dog that guarded the gates of the underworld.'),
  G('roc', 'Roc', { kind: 'volume', value: 2_500_000 }, '🦅', 'In Middle Eastern legend, told in the Arabian Nights, the roc is a bird so huge it could carry an elephant.'),
  G('loch-ness-monster', 'Loch Ness monster', { kind: 'volume', value: 5_000_000 }, '🌊', "In Scottish folklore, Nessie is a long-necked creature said to live in Loch Ness, one of Scotland's deepest lakes."),
  G('kraken', 'Kraken', { kind: 'volume', value: 10_000_000 }, '🐙', 'In Norse legend from Norway, the kraken is a sea monster so big that sailors mistook it for an island.'),
  G('mermaid', 'Mermaid', { kind: 'luck', oneIn: 150 }, '🧜', 'In European folklore, mermaids are half human, half fish, and sailors told tales of them singing on rocks.'),
  G('unicorn', 'Unicorn', { kind: 'luck', oneIn: 200 }, '🦄', "In European folklore, the unicorn is a horse with one spiral horn, and it is Scotland's national animal."),

  // Landmarks, in journey order.
  M('chichen-itza', 'Chichén Itzá', 'El Castillo has 91 steps on each of its 4 sides. Add the top platform and you get 365, one for every day of the year.'),
  M('christ-the-redeemer', 'Christ the Redeemer', "Christ the Redeemer's arms stretch 28 metres wide, and its concrete body is covered in thousands of small soapstone tiles."),
  M('petra', 'Petra', "Petra's Treasury was carved straight out of a cliff of rosy sandstone, and its front is about 39.5 metres tall."),
  M('colosseum', 'Colosseum', 'The Colosseum, opened in AD 80, is about 48.5 metres tall and was built to seat tens of thousands of fans.'),
  M('taj-mahal', 'Taj Mahal', "The Taj Mahal's white marble looks pink at dawn, bright white at midday and glowing by moonlight."),
  M('statue-of-liberty', 'Statue of Liberty', 'From ground to torch tip, the Statue of Liberty stands about 305 feet (93 m) tall.'),
  M('big-ben', 'Big Ben', '"Big Ben" is really the nickname of the Great Bell, and the tower is called Elizabeth Tower.'),
  M('great-pyramid', 'Great Pyramid', 'The Great Pyramid was the tallest human-made structure on Earth for about 3,800 years, until a cathedral spire beat it in 1311.'),
  M('eiffel-tower', 'Eiffel Tower', 'The Eiffel Tower grows a few millimetres taller in summer as its iron expands in the heat.'),
  M('empire-state', 'Empire State Building', 'The Empire State Building has 1,860 stairs from the street to the 102nd floor.'),
  M('burj-khalifa', 'Burj Khalifa', 'The Burj Khalifa is the world\'s tallest building, at 828 metres.'),
  M('machu-picchu', 'Machu Picchu', 'Machu Picchu sits about 2,430 metres above sea level, on a saddle between two Andean peaks.'),
  M('golden-gate', 'Golden Gate Bridge', "The Golden Gate Bridge's International Orange was picked to suit its setting and help passing ships see it."),
  M('mount-fuji', 'Mount Fuji', "Mount Fuji is Japan's highest mountain at 3,776 metres, and a UNESCO World Heritage site."),
  M('mount-everest', 'Mount Everest', "In 2020, Nepal and China jointly announced Everest's official height as 8,848.86 metres."),
  M('marathon', 'Marathon', 'The marathon distance of 42.195 km traces back to the 1908 London Olympics course.'),
  M('great-wall', 'Great Wall of China', 'The Great Wall is many walls built over centuries, adding up to about 21,196 km counting every branch.'),

  // ---- Sticker set 2 (product owner, 2026-11-28), off until stickerSet2On. Keys, names and facts from the art pack
  // (sovafit-ops/sticker-art/round2). Counts avoid the ones rare finds and Legends already use (set2.ts).
  // Light animals: weights below the Microraptor (1 kg) for the Zoo book's order; earned by completed sets.
  S2('hummingbird', 'ladder', 'Hummingbird', '🐦', 'Hummingbirds are the only birds that can fly backwards.', { tier: 'light', weightKg: 0.004, minSets: 1 }),
  S2('mouse', 'ladder', 'Mouse', '🐭', 'A mouse can squeeze through a gap about as wide as a pencil.', { tier: 'light', weightKg: 0.02, minSets: 3 }),
  S2('frog', 'ladder', 'Frog', '🐸', 'Many frogs drink through their skin instead of with their mouths.', { tier: 'light', weightKg: 0.05, minSets: 6 }),
  S2('squirrel', 'ladder', 'Squirrel', '🐿️', 'Squirrels bury thousands of nuts each autumn, and the ones they forget can grow into trees.', { tier: 'light', weightKg: 0.5, minSets: 10 }),
  S2('hedgehog', 'ladder', 'Hedgehog', '🦔', 'A hedgehog has about 5,000 to 7,000 spines, and each one is replaced after about a year.', { tier: 'light', weightKg: 0.8, minSets: 15 }),

  // Workout milestones (the workout that reaches the count).
  S2('red-fox', 'milestone', 'Red fox', '🦊', 'Red foxes can hear a mouse moving under the snow, then pounce on it nose-first.', { requirement: { kind: 'workouts', value: 5 } }),
  S2('wolf', 'milestone', 'Wolf', '🐺', 'Wolves howl to find their pack, and a howl can carry about 10 kilometres in open country.', { requirement: { kind: 'workouts', value: 20 } }),
  S2('brown-bear', 'milestone', 'Brown bear', '🐻', 'Brown bears can run up to about 35 miles per hour, faster than the quickest human sprinter.', { requirement: { kind: 'workouts', value: 40 } }),
  S2('giant-tortoise', 'milestone', 'Giant tortoise', '🐢', 'Giant tortoises can live well over 100 years, longer than almost any other land animal.', { requirement: { kind: 'workouts', value: 125 } }),
  S2('harpy-eagle', 'milestone', 'Harpy eagle', '🦅', "A harpy eagle's back talons can grow up to 13 centimetres long, longer than a grizzly bear's claws.", { requirement: { kind: 'workouts', value: 250 } }),
  S2('simurgh', 'milestone', 'Simurgh', '🪶', 'In Persian legend, the simurgh is a giant, wise bird said to be so old it has seen the world end three times.', { requirement: { kind: 'workouts', value: 750 }, gold: true }),

  // Personal-best counts (the workout in which the count crosses).
  S2('bull', 'pr', 'Bull', '🐂', "Bulls can't see red well: it is the movement of a matador's cape, not its colour, that makes them charge.", { requirement: { kind: 'prs', value: 1 } }),
  S2('ram', 'pr', 'Ram', '🐏', "A bighorn ram's horns can weigh about 14 kilograms, as much as all the other bones in its body.", { requirement: { kind: 'prs', value: 20 } }),
  S2('golden-mammoth', 'pr', 'Golden mammoth', '🦣', 'Woolly mammoth tusks could grow over 4 metres long, curling in a spiral as they grew.', { requirement: { kind: 'prs', value: 75 }, gold: true }),

  // Firsts: a logger feature used for the first time, and the first session started from 9 pm.
  S2('waterfall', 'first', 'Waterfall', '🌊', "Angel Falls in Venezuela is the world's tallest waterfall, dropping 979 metres from top to bottom."),
  S2('otter-pair', 'first', 'Otter pair', '🦦', "Sea otters sometimes hold paws while they sleep so they don't drift apart."),
  S2('oxpecker-and-rhino', 'first', 'Oxpecker & Rhino', '🦏', 'Oxpeckers ride on rhinos eating ticks, and their alarm calls warn the rhino when danger is near.'),
  S2('sova', 'first', 'Sova', '🦉', "Sova means 'owl' in several Slavic languages, and owls can turn their heads about 270 degrees."),

  // Seasonal: once a year, by logging a workout in the window (set2.ts SEASONS).
  S2('new-year-fireworks', 'seasonal', 'New Year Fireworks', '🎆', 'Firework colours come from metals: strontium burns red, copper blue and barium green.'),
  S2('lunar-new-year-lantern', 'seasonal', 'Lunar New Year Lantern', '🏮', 'The Lantern Festival lights up the 15th day of the Lunar New Year, under the first full moon of the year.'),
  S2('halloween-bat', 'seasonal', 'Halloween Bat', '🦇', 'Bats are the only mammals that can truly fly, and their wings are really long fingers joined by skin.'),
  S2('diwali-diya', 'seasonal', 'Diwali Diya', '🪔', 'A diya is a small clay oil lamp, and rows of them are lit at Diwali to celebrate light winning over darkness.'),
  S2('thanksgiving-turkey', 'seasonal', 'Thanksgiving Turkey', '🦃', 'Wild turkeys can fly in short bursts and roost in trees at night, unlike most farm turkeys.'),
  S2('winter-solstice-snowman', 'seasonal', 'Winter Solstice Snowman', '⛄', 'In the Northern Hemisphere, the December solstice is the shortest day of the year.'),

  // Landmarks after week 52 (LANDMARK_JOURNEY_SET2).
  S2('gateway-of-india', 'landmark', 'Gateway of India', '🏛️', 'The Gateway of India in Mumbai was finished in 1924 and stands 26 metres tall beside the Arabian Sea.'),
  S2('hawa-mahal', 'landmark', 'Hawa Mahal', '🏯', "Jaipur's Hawa Mahal has 953 small windows, built so royal women could watch street life unseen."),
  S2('qutub-minar', 'landmark', 'Qutub Minar', '🗼', "Delhi's Qutub Minar is about 73 metres tall, with a winding staircase of 379 steps inside."),
  S2('grand-canyon', 'landmark', 'Grand Canyon', '🏜️', 'The Colorado River carved the Grand Canyon over millions of years, and it is more than 1.8 km deep in places.'),
  S2('old-faithful', 'landmark', 'Old Faithful', '⛲', 'Old Faithful in Yellowstone erupts about 17 times a day, shooting water up to about 56 metres high.'),
  S2('gateway-arch', 'landmark', 'Gateway Arch', '🌉', 'The Gateway Arch in St. Louis is 192 metres tall and exactly as wide as it is tall.'),
];

/** The streak week at which each landmark is reached (spec: Decisions). */
export const LANDMARK_JOURNEY: ReadonlyArray<{ week: number; key: string }> = [
  { week: 1, key: 'chichen-itza' },
  { week: 2, key: 'christ-the-redeemer' },
  { week: 3, key: 'petra' },
  { week: 4, key: 'colosseum' },
  { week: 6, key: 'taj-mahal' },
  { week: 8, key: 'statue-of-liberty' },
  { week: 10, key: 'big-ben' },
  { week: 12, key: 'great-pyramid' },
  { week: 16, key: 'eiffel-tower' },
  { week: 20, key: 'empire-state' },
  { week: 24, key: 'burj-khalifa' },
  { week: 28, key: 'machu-picchu' },
  { week: 32, key: 'golden-gate' },
  { week: 36, key: 'mount-fuji' },
  { week: 40, key: 'mount-everest' },
  { week: 46, key: 'marathon' },
  { week: 52, key: 'great-wall' },
];

/** The journey after week 52 (sticker set 2): about every two months, ending at two years. */
export const LANDMARK_JOURNEY_SET2: ReadonlyArray<{ week: number; key: string }> = [
  { week: 60, key: 'gateway-of-india' },
  { week: 68, key: 'hawa-mahal' },
  { week: 78, key: 'qutub-minar' },
  { week: 88, key: 'grand-canyon' },
  { week: 96, key: 'old-faithful' },
  { week: 104, key: 'gateway-arch' },
];

/** The journey as it stands: the 17 landmarks, plus set 2's six once it is on. */
export function landmarkJourney(set2: boolean): ReadonlyArray<{ week: number; key: string }> {
  return set2 ? [...LANDMARK_JOURNEY, ...LANDMARK_JOURNEY_SET2] : LANDMARK_JOURNEY;
}

/**
 * The stickers added on 2026-11-24 (the dinosaurs and the Legends). Phones before that build crash on a sticker they
 * have no art for, so the server only grants these once every phone is new enough (app_config.new_stickers_min_build,
 * see award_inputs) and the shared rules leave them out until then (planAward's `newStickers`).
 */
export function isNewSticker(def: Pick<StickerDef, 'kind' | 'tier'>): boolean {
  return def.kind === 'legend' || def.tier === 'dino';
}

/**
 * Whether the server grants the new stickers yet, from the app_config row (ios_min_build, new_stickers_min_build):
 * on once the minimum build reaches the first build that knows them. Off for anything unreadable (a missing column,
 * no row, a bad shape). The same rule as the database's new_stickers_on().
 */
export function newStickersOn(row: unknown): boolean {
  if (typeof row !== 'object' || row === null) return false;
  const r = row as Record<string, unknown>;
  const min = r.ios_min_build;
  const need = r.new_stickers_min_build;
  return typeof min === 'number' && typeof need === 'number' && need > 0 && min >= need;
}

/** A sticker of set 2 (2026-11-28): granted and shown only once stickerSet2On. */
export function isStickerSet2(def: Pick<StickerDef, 'set'>): boolean {
  return def.set === 2;
}

/**
 * Whether the server grants sticker set 2 yet, from the app_config row (ios_min_build, sticker_set2_min_build): on
 * once the minimum build reaches the first build with its art. Null (how it ships), missing or unreadable: off. The
 * same rule as the database's sticker_set2_on().
 */
export function stickerSet2On(row: unknown): boolean {
  if (typeof row !== 'object' || row === null) return false;
  const r = row as Record<string, unknown>;
  const min = r.ios_min_build;
  const need = r.sticker_set2_min_build;
  return typeof min === 'number' && typeof need === 'number' && need > 0 && min >= need;
}

/** Whether the Zoo book shows this sticker, given which sets are on (an owned one always shows: see the apps). */
export function stickerShown(def: StickerDef, newStickers: boolean, set2 = false): boolean {
  if (isStickerSet2(def)) return set2;
  return newStickers || !isNewSticker(def);
}

/**
 * How many stickers the Zoo book holds: 60 until the new stickers are on (newStickersOn), then 104, plus set 2's 30
 * once it is on (stickerSet2On).
 */
export function collectionSize(newStickers: boolean, set2 = false): number {
  return STICKERS.filter((s) => stickerShown(s, newStickers, set2)).length;
}

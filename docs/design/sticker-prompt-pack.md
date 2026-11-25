# Sticker Prompt Pack (AI-generated art)

How to generate CalTracker's animal and landmark stickers with an AI image tool so all 104 images look like one set (the first 60, plus 21 dinosaurs and 23 Legends added on 2026-11-24). The animal list is in `collection.md`.

## Which tool
- **Adobe Firefly** (recommended): Adobe says it's trained on licensed and public-domain content and marks outputs as commercially safe. It has a "Style reference" upload, which keeps the set consistent.
- **ChatGPT image generation:** also fine for commercial use under OpenAI's terms. You can keep everything in one chat and say "same style as before".
- Use one tool for the whole set. Mixing tools breaks consistency.

**Note:** purely AI-generated images generally can't be copyrighted in the US, so others could copy them. The CalTracker name and brand stay protectable.

## Step-by-step
1. **Make 3 anchor stickers first:** Capybara (exotic), Corgi (common) and Okapi (rare). Generate 4–8 options each and pick the cutest.
2. **Lock the style.** Upload your favourite anchor as the **style reference** (Firefly) or say "match this exact style" (ChatGPT) for every remaining animal.
3. **Generate the rest** using the master prompt plus each animal's subject line below. Make 2–4 options per animal and pick one.
4. **Save** each pick as a PNG, at least 1024×1024, named `animal-name.png` (e.g. `red-panda.png`), into one folder.
5. **Hand the folder to Claude.** `scripts/process-stickers.ts` trims and centres each sticker with 4% transparent padding and exports WebP files: `<key>.webp` (512 px), `<key>-sm.webp` (256 px) and `<key>-locked.webp` (a 256 px silhouette, solid #121212 at 12% opacity), into `apps/mobile/assets/stickers/` and `apps/web/public/stickers/`. It also regenerates `apps/mobile/src/lib/sticker-assets.ts`. The source PNGs are not committed. ChatGPT already draws the white die-cut border, so the script keeps it as is. Run: `pnpm --filter @caltracker/scripts exec tsx process-stickers.ts [inDir]` (inDir defaults to the main checkout's `art/stickers`).

## ChatGPT quick-start (chosen route: your ChatGPT subscription, by hand)
1. Start **one new chat** and keep using it for the whole set, so the style stays consistent.
2. **First message:** paste the master prompt below with `[SUBJECT]` replaced by the capybara line. Add at the end: "Output as a PNG with a transparent background. Make 1 image."
3. If it isn't cute enough, say what to change ("rounder, bigger eyes, thicker outline") until you love it. Then do the same for **corgi** and **okapi**. These three are your anchors.
4. **Every next animal:** "Same exact style as the capybara, corgi and okapi above: [SUBJECT]. Transparent PNG." Use the subject lines from the tables below.
5. Download each image and name it exactly as the table says, e.g. `red-panda.png`. Save everything into `~/Desktop/caltracker-stickers/`.
6. If ChatGPT says you've hit an image limit, stop and continue later **in the same chat**.
7. When the folder is complete, or partly done, tell Claude. It will check names, flag any that drift in style, and process them into app stickers.

## Master prompt (use for every animal)
> A single cute chibi **[SUBJECT]** sticker illustration. Big head, small body, large glossy dark eyes with a white highlight, tiny smile, soft rosy cheeks. Rounded, chunky, simple shapes. Flat colours with very soft shading, thick dark outline (#121212) around the whole character. Playful and lovable, like a premium collectible sticker. Centered, full body, facing slightly toward the viewer, plain pure white background, no text, no border, no shadow, no props unless described.

**Palette hint (optional, add if colours drift):** "use soft pastel accents of lime green #C8F169, pink #FFC9E3 and sky blue #B9E3FF where natural".

**Avoid (Firefly "exclude" / add to the ChatGPT prompt):** realistic, photo, 3D render, text, watermark, multiple animals, busy background, scary, sharp teeth.

## Subject lines

### Common
| File | [SUBJECT] |
|---|---|
| rabbit.png | fluffy grey bunny rabbit with floppy ears |
| cat.png | orange tabby cat sitting with a curled tail |
| corgi.png | Pembroke Welsh corgi with big ears and a fluffy bum |
| golden-retriever.png | happy golden retriever puppy with a wagging tail |
| goat.png | white baby goat with tiny horns |
| sheep.png | fluffy white sheep with a round woolly body |
| pig.png | round pink piglet with a curly tail |
| horse.png | chestnut horse with a flowing mane |
| cow.png | black-and-white dairy cow with a pink nose |
| elephant.png | grey baby elephant with big round ears, trunk raised |

### Exotic
| File | [SUBJECT] |
|---|---|
| red-panda.png | red panda with a striped bushy tail |
| koala.png | grey koala hugging a eucalyptus branch |
| emperor-penguin.png | emperor penguin with a yellow neck patch |
| snow-leopard.png | snow leopard cub with spotted fur and a long fluffy tail |
| capybara.png | relaxed capybara with a small orange on its head |
| kangaroo.png | kangaroo with a joey peeking out of its pouch |
| giant-panda.png | giant panda chewing bamboo |
| gorilla.png | friendly silverback gorilla, sitting |
| lion.png | lion with a big round fluffy mane |
| polar-bear.png | white polar bear cub |
| moose.png | moose with big round antlers |
| bison.png | shaggy brown American bison |
| walrus.png | chubby walrus with small tusks and whiskers |
| giraffe.png | giraffe with a long neck and ossicones |
| hippo.png | round purple-grey hippo, mouth slightly open in a smile |
| rhino.png | grey rhino with one rounded horn |
| orca.png | orca whale jumping, black and white |
| whale-shark.png | whale shark with white spots |
| humpback-whale.png | humpback whale with long pectoral fins |
| blue-whale.png | huge friendly blue whale, spout of water |

### Rare finds
| File | [SUBJECT] |
|---|---|
| axolotl.png | pink axolotl with frilly gills |
| quokka.png | smiling quokka |
| fennec-fox.png | fennec fox with enormous ears |
| pangolin.png | pangolin curled slightly, with scales |
| okapi.png | okapi with striped legs |
| snowy-owl.png | white snowy owl with golden eyes |
| pink-fairy-armadillo.png | tiny pink fairy armadillo |
| white-tiger.png | white tiger cub with dark stripes and blue eyes |
| golden-snub-nosed-monkey.png | golden snub-nosed monkey with golden fur and a blue face |
| narwhal.png | narwhal with a spiral tusk |

### Ultra-rare
| File | [SUBJECT] |
|---|---|
| pink-river-dolphin.png | pink Amazon river dolphin |
| kakapo.png | green kākāpō parrot, round and fluffy |
| white-peacock.png | white peacock with its tail fanned out |

### Dinosaurs (added 2026-11-24)
| File | [SUBJECT] |
|---|---|
| microraptor.png | tiny feathered Microraptor dinosaur with four iridescent dark-blue feathered wings |
| compsognathus.png | tiny green Compsognathus dinosaur, chicken-sized, running pose |
| velociraptor.png | small feathered Velociraptor dinosaur, turkey-sized, brown and cream feathers, friendly (not scary) |
| pteranodon.png | Pteranodon flying reptile with a long head crest and wide leathery wings |
| oviraptor.png | feathered Oviraptor dinosaur gently sitting on a nest of eggs |
| dilophosaurus.png | Dilophosaurus dinosaur with two thin rounded crests on its head (no neck frill) |
| pachycephalosaurus.png | Pachycephalosaurus dinosaur with a big round dome-shaped head |
| allosaurus.png | Allosaurus dinosaur with small horn ridges above its eyes, friendly smile |
| parasaurolophus.png | Parasaurolophus duck-billed dinosaur with a long curved tube crest |
| iguanodon.png | Iguanodon dinosaur standing with thumb spikes |
| stegosaurus.png | Stegosaurus dinosaur with back plates and a spiked tail |
| ankylosaurus.png | Ankylosaurus armoured dinosaur with a club tail |
| triceratops.png | Triceratops dinosaur with three horns and a big frill |
| woolly-mammoth.png | woolly mammoth with shaggy brown fur and curved tusks |
| spinosaurus.png | Spinosaurus dinosaur with a tall sail on its back and a long snout |
| t-rex.png | Tyrannosaurus rex dinosaur with tiny arms and a big friendly grin (no sharp teeth showing) |
| mosasaurus.png | Mosasaurus giant sea reptile with flippers, swimming pose |
| diplodocus.png | Diplodocus long-necked dinosaur with a very long whip tail |
| brachiosaurus.png | Brachiosaurus dinosaur with a very long neck raised high |
| megalodon.png | Megalodon giant prehistoric shark, smiling with mouth closed |
| argentinosaurus.png | Argentinosaurus huge long-necked titanosaur dinosaur |

### Legends (added 2026-11-24)
| File | [SUBJECT] |
|---|---|
| phoenix.png | phoenix bird made of warm orange and gold feathers with soft flame-like tail feathers |
| yeti.png | fluffy white yeti with a light blue face, standing in a little bit of snow |
| baku.png | Japanese baku dream-eater: a gentle tapir-like creature with a short trunk, with a tiny crescent moon |
| jackalope.png | jackalope: a brown bunny with small deer antlers |
| chimera.png | chimera: a lion with a goat head on its back and a snake-tipped tail, all cute and friendly |
| minotaur.png | minotaur: a small strong bull-headed hero with little horns, friendly |
| griffin.png | griffin with an eagle head and wings and a lion body |
| manticore.png | manticore: a lion with small bat wings and a curled spiky tail, friendly |
| selkie.png | selkie: a grey seal with a soft seal-skin cloak |
| kelpie.png | kelpie: a water horse with a seaweed mane, blue-green |
| sphinx.png | sphinx with a lion body and a pharaoh headdress, sitting |
| pegasus.png | Pegasus: a white winged horse with feathered wings |
| centaur.png | centaur: half horse, half friendly young archer with a bow |
| dragon.png | European dragon, green with small wings and a rounded snout |
| kitsune.png | kitsune: an orange fox with several fluffy tails |
| qilin.png | qilin: a Chinese hooved creature with a golden scaly body, flowing mane and one small horn |
| hydra.png | hydra: a friendly teal serpent with three heads |
| cerberus.png | Cerberus: a cute three-headed black puppy |
| roc.png | roc: a gigantic eagle carrying a small cloud |
| loch-ness-monster.png | Loch Ness monster: a green long-necked lake creature peeking out of the water |
| kraken.png | kraken: a purple giant squid-octopus with curly tentacles |
| mermaid.png | mermaid with a teal fish tail and flowing hair, sitting on a rock |
| unicorn.png | unicorn: a white horse with a spiral golden horn and pastel rainbow mane |

For Legends, optionally add to the master prompt: "a soft golden glow around the character". For the new ones, attach capybara, corgi and okapi from `art/stickers/` as style anchors, keep the file names exactly as listed (they are the catalogue keys), and rerun `scripts/process-stickers.ts`: the emoji placeholders give way to the art.

### Landmarks (distance badges)
For landmarks, swap the master prompt's first line to: "A single cute, simplified **[SUBJECT]** sticker illustration, rounded chunky shapes…". Keep the rest the same.

| File | [SUBJECT] |
|---|---|
| statue-of-liberty.png | Statue of Liberty |
| big-ben.png | Big Ben clock tower |
| eiffel-tower.png | Eiffel Tower in daylight |
| empire-state.png | Empire State Building |
| burj-khalifa.png | Burj Khalifa skyscraper |
| golden-gate.png | Golden Gate Bridge |
| mount-fuji.png | Mount Fuji with a snowy peak |
| mount-everest.png | Mount Everest peak with a little flag |
| marathon.png | a finish-line banner with a running shoe |
| chichen-itza.png | the El Castillo step pyramid at Chichén Itzá |
| christ-the-redeemer.png | the Christ the Redeemer statue on top of a green mountain |
| petra.png | the Treasury of Petra carved into rosy pink rock |
| colosseum.png | the Colosseum in Rome |
| taj-mahal.png | the Taj Mahal with its white dome |
| great-pyramid.png | the Great Pyramid of Giza with a little sand dune |
| machu-picchu.png | the Machu Picchu ruins on a green mountain peak |
| great-wall.png | a section of the Great Wall of China winding over green hills |

## Quality checklist (before handing over)
- One animal per image, whole body visible, nothing cut off.
- Same outline thickness and eye style as the anchors.
- No text, logos or watermarks.
- Looks cute at thumbnail size: squint test at ~60 px.

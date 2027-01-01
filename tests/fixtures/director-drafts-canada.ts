import type { DirectorDraft, DirectorWriterInput } from "../../src/lib/video-generation/director-writer";

/**
 * 一件加拿大小店的商品（蜂蜡保鲜布三条装），英语和魁北克法语各一份草稿，画面相同、只有话不同。
 * 照写手自己的规矩写的，**不是模型写出来的**：用来证明合格的英文稿、法文稿在检查里不会被误伤。
 */
const PHOTOS = [
  { id: "wraps-set", url: "https://blob.example/wraps-set.jpg" },
  { id: "wraps-weave", url: "https://blob.example/wraps-weave.jpg" },
];

export const WRAPS_EN_INPUT: DirectorWriterInput = {
  description:
    "Reusable beeswax food wraps, set of three (small, medium, large), mustard, sage and terracotta. Organic cotton, Canadian beeswax and jojoba oil. The warmth of your hands seals them over a bowl. Rinse in cool water and reuse for about a year. $24.99 a set, handmade in Halifax.",
  photos: PHOTOS,
  durationSec: 15,
  aspectRatio: "9:16",
};

export const WRAPS_FR_INPUT: DirectorWriterInput = {
  description:
    "Emballages alimentaires réutilisables à la cire d'abeille, ensemble de trois (petit, moyen, grand), moutarde, sauge et terracotta. Coton biologique, cire d'abeille canadienne et huile de jojoba. La chaleur des mains suffit à les sceller sur un bol. On les rince à l'eau froide et ils durent environ un an. 24,99 $ l'ensemble, faits à la main à Québec.",
  photos: PHOTOS,
  durationSec: 15,
  aspectRatio: "9:16",
};

function wraps(copy: { voice: string; lines: string[]; notes: string[]; scenario: DirectorDraft["scenario"] }): DirectorDraft {
  const { voice, lines, notes, scenario } = copy;
  const say = (effect: string, index: number) => `${effect}; the voice says "${lines[index]}"`;
  return {
    scenario,
    productType: "soft",
    productTypeReason: "Waxed cloth: touch and drape are the proof",
    genre: "fmcg",
    genreReason: "Low-price set for the feed: hook on the plastic, end on the order",
    photos: [
      { photo: "photo-1", kind: "product", useInVideo: true, role: "the three wraps: mustard, sage and terracotta cotton, pinked edges; ignore the background" },
      { photo: "photo-2", kind: "product", useInVideo: true, role: "cloth close-up: waxed weave and pinked edge" },
    ],
    openingFrame:
      "A bright small apartment kitchen in the late morning. Hands only: two hands hold a strip of clear plastic film just above a white ceramic bowl of cut cucumber on a pale wooden counter. The three folded wraps from photo-1 lie stacked beside the bowl, the mustard one on top. Soft daylight from a window on the left. Close shot from slightly above at counter height.",
    logline: "Plastic film bunches over a bowl, and a mustard beeswax wrap warmed by two hands seals it at once.",
    look: "Handheld phone-style home ad, bright window daylight, close shots, hard cuts on the beat.",
    openingState: "Two hands hold plastic film above a bowl of cucumber, the three folded wraps stacked beside it.",
    voice,
    music: "upbeat acoustic pop around 115 bpm with claps and plucked guitar, ends on a clean hit",
    shots: [
      {
        fromSec: 0,
        toSec: 2,
        action: "Hands only: both hands pull the strip of clear plastic film over the bowl and it clings to itself in a ball.",
        space: "Pale wooden counter in a small bright kitchen, the folded wraps stacked beside the bowl.",
        framing: "Close shot from slightly above at counter height.",
        camera: "Fast but controlled push in to the bowl.",
        light: "Soft daylight from a window on the left.",
        sound: say("A crackle of plastic", 0),
        note: notes[0],
      },
      {
        fromSec: 2,
        toSec: 5,
        action: "Hard cut. Hands only: two palms already resting on the mustard wrap press its edge down round the bowl rim, slowly, and the cloth keeps the folds.",
        framing: "Close shot, cloth and rim fill the picture, weave as in photo-2.",
        camera: "Locked off at counter height.",
        sound: say("A soft waxy crinkle", 1),
        note: notes[1],
      },
      {
        fromSec: 5,
        toSec: 8,
        action: "Hard cut. Hands only: one hand holding the covered bowl by its base tilts it on its side above the counter; the wrap stays tight and the cucumber stays in.",
        framing: "Close shot from the front, covered bowl centred.",
        camera: "Locked off at counter height.",
        sound: say("Cucumber slides against ceramic", 2),
        note: notes[2],
      },
      {
        fromSec: 8,
        toSec: 10,
        action: "Hard cut. Hands only: both hands hold the sage wrap flat under a thin stream of cool tap water and clear drops run off its surface.",
        framing: "Close shot from the side at sink height.",
        camera: "Static.",
        sound: say("Running water", 3),
        note: notes[3],
      },
      {
        fromSec: 10,
        toSec: 12,
        action: "Hard cut. Hands only: one hand sets a half lemon wrapped in the terracotta cloth on the fridge shelf.",
        framing: "Close shot at shelf height.",
        camera: "Static.",
        sound: say("A soft tap on glass", 4),
        note: notes[4],
      },
      {
        fromSec: 12,
        toSec: 15,
        action: "Hard cut. The three wraps lie fanned on the pale counter, mustard, sage and terracotta, and a hand gives them one light pat.",
        framing: "Product close shot arranged as in photo-1, wraps centred and large.",
        camera: "Short push in that stops dead.",
        sound: say("A soft pat", 5),
        note: notes[5],
      },
    ],
    endState: "The three wraps rest fanned on the pale counter in daylight, hand gone, picture still.",
    throughout: [
      "the wraps stay exactly as photo-1 in colour and print",
      "exactly three wraps in the set: mustard, sage, terracotta",
      "only hands and forearms in a plain cream sweater are seen",
    ],
  };
}

export function wrapsEnglishDraft(): DirectorDraft {
  return wraps({
    voice: "a warm young female voice speaking Canadian English, upbeat and close-mic",
    lines: ["Plastic wrap, again?", "Warm it in your hands and it seals.", "Tip it over. Nothing moves.", "Rinse it cool, use it again.", "Leftovers, lunches, half a lemon.", "Three sizes, one set. Order yours today."],
    notes: ["Plastic film bunches over a bowl", "Two palms press the wrap round the rim", "The covered bowl is tipped, nothing falls", "The sage wrap rinses clean", "A wrapped lemon goes in the fridge", "All three wraps on the counter"],
    scenario: {
      who: "Home cooks tired of plastic wrap, buying for themselves",
      where: "A small home kitchen",
      moment: "Putting leftovers away after lunch",
      trouble: "Plastic film balls up and never seals",
      after: "The bowl is sealed in two seconds",
      emotion: "The small satisfaction of a tidy counter",
    },
  });
}

export function wrapsFrenchDraft(): DirectorDraft {
  return wraps({
    voice: "a warm young female voice speaking Québec French, upbeat and close-mic",
    lines: ["Encore du plastique?", "On le réchauffe des mains, et ça scelle.", "On penche le bol : rien ne bouge.", "Un rinçage, et ça repart.", "Restants, lunchs, moitié de citron.", "Trois formats, un ensemble. Commandez le vôtre."],
    notes: ["La pellicule plastique se froisse sur le bol", "Les paumes pressent le tissu sur le rebord", "Le bol couvert penche, rien ne tombe", "Le tissu sauge se rince à l'eau", "Un citron emballé va au frigo", "Les trois emballages sur le comptoir"],
    scenario: {
      who: "Des gens qui cuisinent à la maison et n'aiment pas le plastique",
      where: "Une petite cuisine",
      moment: "Ranger les restants après le dîner",
      trouble: "La pellicule plastique se colle et ne scelle jamais",
      after: "Le bol est scellé en deux secondes",
      emotion: "Le petit plaisir d'un comptoir rangé",
    },
  });
}

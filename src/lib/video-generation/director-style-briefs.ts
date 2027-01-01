/**
 * 每种风格、每种开场交给导演写手的拍法要求（英文，直接拼进写手的用户消息）。只在服务端和命令行用：
 * 风格的名字、分组、一句话说明在 director-line-policy.ts（那个文件会进浏览器），这里的内容是我们的出片配方，不下发给客户端。
 * 两边按 id 对应；加风格时两个文件各加一条。写法规矩见 policy 文件头。
 *
 * 2026-11-18 对照过公开的带货短视频做法（TikTok / 抖音的带货脚本结构、几家 AI 广告工具列的常用格式）：反复出现的是
 * 痛点→解决（问题、烦、拿起商品、更省事、松口气）、第一人称开箱（期待、拆开、亮相、细看、第一反应）、
 * 值不值得买（先说顾虑、看得见的检查、一件要知道的小事、适合谁）、融进日常、前后对比、卖点演示、轻喜剧。
 * 这些我们都有对应的风格。那些文章给的效果数字都没有出处，这里只取结构，不取数字。
 *
 * 2026-12-31 起，旁白一律是品牌自己在说话：以前「真实测评」「卖点实测」编了一个买家和一次测试出来
 *（加拿大《竞争法》第 74.01、74.02 条管的就是没有依据的测试和假的买家证言），担责任的是发片的商家。
 * 两种风格的拍法留着，改成店家带你细看一遍、当面演示一个功能。
 */
import type { HookAngleId } from "@/lib/create/hook-angles";
import { DIRECTOR_LINE_TEMPLATE_ID } from "@/lib/video-generation/director-line-policy";

export const DIRECTOR_STYLE_BRIEFS: Readonly<Record<string, string>> = {
  [DIRECTOR_LINE_TEMPLATE_ID]:
    "Fast e-commerce ad. Hook with the trouble moment as one physical action. Then one selling point per shot, each an action with a visible result, hard cuts on the beat, bright clean daylight, the product large in frame. Hands do most of the work; at most one face-visible reaction. Punchy upbeat lines, one per selling point; pop beat with claps.",
  tpl_emotion_story:
    "Emotion-led e-commerce ad. Shot 1 opens on the person who uses the product in the best moment it gives them, from behind or cropped below the chin, the product clearly in the picture; the laugh itself lands in shot 2, face visible. The trouble is only told by contrast in a later shot. Give two or three face-visible reaction shots of that same person across the film, each separated by a product close-up that shows one selling point as an action with a visible result. Warm bright home daylight, soft backgrounds, gentle handheld. A warm caring voice; light acoustic pop with ukulele or soft guitar. End on the product hold.",
  tpl_pain_solution:
    "Problem then solution. Spend the first two shots on the trouble without the product: the visible mess or struggle, in flat everyday light. Cut to the product entering the scene, then repeat the first trouble framing with the product in use so the difference is seen in the same composition. One proof shot of the core selling point as action and visible result, then one beat of visible relief on the person the product is for (a small smile, a relaxed body) with the clean result left in frame, before the product hold. For health, beauty or weight products never compare a body, skin or face before and after: show the routine getting easier instead. Lines name the trouble first, then turn confident; the music lifts when the product appears.",
  tpl_texture_closeup:
    "Texture film. Shot 1 opens on a macro of the material with light gliding across it, not on a trouble moment. Slow and close throughout: macro shots of material, stitching, surface and edges, with light from one named source. Hands touch, press, fold or pour once per shot, unhurried. No faces. Soft side light with gentle shadows, shallow focus. Sound comes first: the material's own sounds are clear; two or three quiet lines at most; a sparse piano or ambient bed.",
  tpl_unboxing_pov:
    "First-person unboxing and first use, filmed like a phone clip. The camera looks down at two hands and nobody else is seen. Shot 1 opens on the two hands opening the package or lifting the product into frame, not on a trouble moment; turn it once to show what it is, touch the detail that matters, then use it for the first time in the place it belongs, and give one first-reaction beat right after that first use (a pleased pause, a second touch, or the person it is for reacting). Natural room light, slight handheld breathing, close and medium-close shots. A friendly casual voice for the shop, as if showing it to a friend, never claiming to have bought it; light upbeat background beat.",
  tpl_proof_demo:
    "Feature demo. Pick the single feature that matters most and show it working once, simply enough to follow at a glance. Shot 1 sets it up as an action. The demo itself is one unbroken shot of four to six seconds with a locked camera, so the result is seen happening, never cut around. One shot of the product before, one after. Show only what the description says the product does: never call it a test, never give a score or a measurement, never set it against another product. Bright even light, plain background, hands only. A plain, confident voice for the shop that says what to watch and what it does for you; a light steady beat that pauses on the result.",
  tpl_three_reasons:
    "Three-reasons ad. After a two-second hook, give exactly three selling points as three equal beats; each beat is one action with a visible result and one short spoken line that begins by counting it in the language of the spoken lines (first, second, third). Use the same framing rhythm for all three so the count is felt. Hard cuts on the beat, bright clean light, product large in frame, hands do the work. End on the product hold with the call to action. An energetic, clear voice; a pop beat with one accent per reason.",
  tpl_offer_promo:
    "Offer spot. First half: show what the buyer gets, as two or three quick actions with visible results, so the value is clear before any deal is mentioned. Second half: the offer, stated only in spoken lines and only with facts given in the description (never invent a price, discount, deadline or quantity; if none is given, say only that it is available now). Show quantity physically, such as the full set laid out or a second pack placed beside the first. Bright light, fast hard cuts. An upbeat, direct voice with urgency but no shouting; a driving beat that lifts on the final product hold.",
  tpl_question_answer:
    "Question and answer. Shot 1 is the buyer's most common doubt about this kind of product, spoken as a short question in voice-over while the picture shows the doubtful moment as one physical action. Every following shot answers by demonstration, one action with a visible result, never by a person explaining to camera. Close with the product hold and a line that turns the answer into the reason to buy. Bright everyday light, hands and partial figures, at most one face-visible reaction. A friendly, knowing voice; a light beat.",
  tpl_ugc_review:
    "Closer look, filmed like a phone clip. A casual voice-over for the shop, like showing a friend the product across the counter; nobody talks to the lens. Most shots are two hands going over the product on a table, one thing per shot (feel it, fold it, open it, line up the pieces), filmed close from the side the hands come from; at most three shots show it in real use, one of them face-visible, looking at the product. Order: what people ask before buying, as a question; two or three things that can be seen on camera; one small thing worth knowing, only from the description or photos; then who it suits. The voice is never a customer or a reviewer: no purchase story, rating, score or verdict. Window light, slight handheld movement. Very light music under the voice.",
  tpl_lifestyle_scene:
    "Lifestyle scene. The product belongs to one calm, desirable moment of daily life in one place. Shot 1 opens on that place in its light, with the product already part of the scene, not on a trouble moment. Two to four unhurried shots: the person arrives at the moment, uses the product once with one clear gesture, enjoys the result. One face-visible shot with a relaxed expression, looking away from the lens. Warm directional light from one named source, soft shadows, shallow focus, slow push-ins. One or two quiet lines about how it feels; a mellow acoustic or lo-fi bed.",
  tpl_day_in_life:
    "A day with the product. Three moments of one day in time order, morning, midday and evening, in three different places where it would really be used (for example at the table, out and about, winding down), each a group of shots where the product does one different job; never the same place or the same action twice. Name the time through the light in each beat (cool early window light, bright midday, warm lamp). Keep the same person throughout, described once; partial figure and hands, with one face-visible smile in the evening beat. Hard cuts between times of day. Short lines that mark the time and the benefit; a light beat that warms toward the end. Finish on the product hold.",
  tpl_gift_moment:
    "Gift moment. Shot 1 opens on two hands closing a plain gift box or tying a ribbon around the product, not on a trouble moment. Then the handover seen from the giver's side, the receiver opening it, and one face-visible delighted reaction of the receiver looking at the gift. One close shot shows the detail that makes it worth giving. The giver appears only as hands and sleeves. Warm indoor light, shallow focus, gentle movement. One warm line about who it is for and one about why it is a good gift; soft piano or acoustic guitar. End on the product hold beside the opened box.",
  tpl_scene_montage:
    "Many-uses montage. The same product in three different places or uses, each a two to three second beat showing one action with a visible result. Hold the product at a similar size and position in the frame across the three beats so the cuts feel matched. Change the place and the light clearly between beats and restate the product's look in every beat so it stays identical. Hands and partial figures, at most one face-visible reaction. Punchy lines that name each use; an upbeat pop track with a hit on each cut. End on the product hold.",
  tpl_still_life:
    "Still-life film. No people and no hands. Shot 1 opens on the product resting on one styled surface with two or three plain props that suit it, not on a trouble moment. The product stays still in every shot; only the light and the camera move: a slow light sweep, a slow push-in, one slow rack focus from a prop to the product. Three or four shots of four seconds or longer. One named light source, long soft shadows, a restrained palette taken from the product's own colours. At most two quiet lines; sparse ambient music with room tone.",
  tpl_asmr_immersive:
    "Sound-first immersive film. The product's own sounds lead: each shot is one slow, deliberate hand action in close-up, and the sound line names the exact sound that action makes. Shot 1 opens on the first touch of the product, not on a trouble moment. No music until the last shot, and then only a soft pad. Spoken words are limited to one short whispered line on the final product hold. Hands only, clean nails, slow precise movements. Soft top light on a quiet plain surface, very shallow focus, locked camera.",
  tpl_launch_reveal:
    "Launch reveal. Shot 1 opens on the product as a dark silhouette on a dark plain surface while a narrow beam of light begins to cross it, not on a trouble moment. Then the light finds one detail, then a second detail, then the whole product is revealed in full even light and held. Four or five shots; the product does not move, the light does. One hand may enter once to lift or turn it slightly in the final reveal. Controlled studio light with a single key and a soft rim. A low, assured voice with two short lines; music that builds from a low pulse to one clean hit on the reveal.",
  tpl_fashion_wear:
    "Worn-and-styled film, for things a person wears or carries. Shot 1 opens on the item already worn, cropped from the shoulders down, as the wearer takes one step into the light, not on a trouble moment. Show drape, outline and how it moves with a few restrained gestures: a turn, a hand smoothing the fabric, a close shot of one material detail, a walking shot from behind. At most one face-visible shot, in profile, looking away from the lens. Keep the item's colour and pattern exactly as photographed. Soft daylight or a clean studio wall. Two short lines about material and fit; a minimal, confident beat.",
  tpl_everyday_comedy:
    "Light everyday comedy. One small, harmless mishap that everyone recognises, shown as a physical action, followed by a one-second pause on a deadpan face-visible reaction: the reaction carries the joke, not a punchline. Then the product solves it with one easy action and the same person gives a small satisfied look. One person on screen, described once; nobody is mocked or hurt. Bright flat everyday light, locked or gently handheld camera, hard cuts timed for comedy. A dry, amused voice-over; playful pizzicato or light percussion that stops dead on the pause.",
  tpl_relationship_story:
    "A small story between two people, told through one gesture. Shot 1 opens on one person noticing the other's small need, shown as an action, not on a product shot. The product enters as the answer to that need: it is quietly prepared, handed over or put in place, and the second person's response closes the story with a look or a touch, not a speech. Only one person is ever face-visible; the other appears as hands, back or shoulder. No dialogue between them: one voice-over line near the start and one at the end. Warm home light, slow gentle movement; soft piano. End on the product in use.",
  tpl_place_tour:
    "Place tour (use the PLACE TOUR rules). A first-person walk through the real spaces in the photos, in the order a visitor meets them: entrance, then each working area, then the finished goods. Alternate wide walking shots with hands-only close-ups of the work. Keep buildings, signs and layouts exactly as photographed. A lively host-style narration, one fact per shot; light upbeat beat.",
};

/** 这种风格的拍法要求；不认识的 id（含「自动匹配」的 null）→ null。 */
export function directorStyleBrief(id: string | null | undefined): string | null {
  const key = id?.trim();
  return key ? DIRECTOR_STYLE_BRIEFS[key] ?? null : null;
}

/**
 * 商家选的开场（创作页「换个开头」）。以前是在描述后面补一句话，而写手的规矩是「描述只是事实，不是指令」，
 * 选了等于没选；现在单独一栏，分量和风格一样。开场画面跟着镜头 1 走，所以两样一起交代。
 */
export const DIRECTOR_OPENING_BRIEFS: Readonly<Record<HookAngleId, string>> = {
  pain: "Open on the trouble. Shot 1 is one small, visible, slightly awkward moment of not having the product, as one physical action; the product comes in at shot 2 and settles exactly that. The opening image is the instant before the trouble, with the product resting out of use at the edge of the picture.",
  result:
    "Open on the result. Shot 1 already shows the finished state the buyer wants, the product in place, held long enough to read. Shot 2 goes back to the moment before, and the next shots show how it got there. For this film only, openingFrame and openingState show that finished state instead of the moment before the action.",
  detail:
    "Open on a detail. Shot 1 is an extreme close-up of the product's most tactile detail, camera locked, while light or one fingertip moves across it. Shot 2 pulls back to who uses it and where. The opening image is that close-up.",
  contrast:
    "Open on a contrast. Shots 1 and 2 are back to back in the same place, framing and camera height: first without the product, then with it, so the difference reads at the cut. Never a split screen or two pictures side by side. The opening image is the first of the two. For health, beauty or weight products never compare a body, skin or face: contrast two ways of doing the same everyday task.",
};

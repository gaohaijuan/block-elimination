/**
 * Praise word art (style A "candy gloss", Codex image_gen, task block-praise-art).
 * Sizes are source pixels; box = content box [x, y, w, h]; center = alpha-weighted visual centre.
 */
export const PRAISE_SPRITES = {
  combo_label: { w: 230, h: 132, box: [12, 12, 206, 108], center: [115.0, 67.3] },
  digit_0: { w: 113, h: 132, box: [12, 12, 89, 108], center: [56.0, 65.6] },
  digit_1: { w: 88, h: 132, box: [12, 12, 64, 108], center: [48.7, 62.8] },
  digit_2: { w: 108, h: 132, box: [12, 12, 84, 108], center: [53.6, 67.8] },
  digit_3: { w: 108, h: 132, box: [12, 12, 84, 108], center: [54.2, 66.4] },
  digit_4: { w: 117, h: 132, box: [12, 12, 93, 108], center: [60.6, 66.8] },
  digit_5: { w: 108, h: 132, box: [12, 12, 84, 108], center: [53.2, 65.1] },
  digit_6: { w: 112, h: 132, box: [12, 12, 88, 108], center: [55.6, 67.8] },
  digit_7: { w: 110, h: 132, box: [12, 12, 86, 108], center: [54.5, 57.0] },
  digit_8: { w: 111, h: 132, box: [12, 12, 87, 108], center: [55.0, 66.4] },
  digit_9: { w: 109, h: 132, box: [12, 12, 85, 108], center: [53.6, 64.6] },
  glyph_plus: { w: 130, h: 132, box: [12, 12, 106, 108], center: [64.5, 65.3] },
  glyph_x: { w: 131, h: 132, box: [12, 12, 107, 108], center: [64.9, 65.1] },
  new_record: { w: 326, h: 132, box: [12, 12, 302, 108], center: [163.5, 63.2] },
  praise_1: { w: 416, h: 192, box: [12, 12, 392, 168], center: [201.2, 97.0] },
  praise_2: { w: 532, h: 192, box: [12, 12, 508, 168], center: [263.7, 97.4] },
  praise_3: { w: 395, h: 192, box: [12, 12, 371, 168], center: [192.0, 97.5] },
  praise_4: { w: 539, h: 192, box: [12, 12, 515, 168], center: [257.7, 94.0] },
  praise_clear: { w: 411, h: 192, box: [12, 12, 387, 168], center: [202.1, 95.3] },
  praise_tutorial: { w: 687, h: 192, box: [12, 12, 663, 168], center: [336.6, 95.9] },
  praise_1_en: { w: 436, h: 192, box: [12, 12, 412, 168], center: [208.4, 100.5] },
  praise_2_en: { w: 521, h: 192, box: [12, 12, 497, 168], center: [261.6, 100.0] },
  praise_3_en: { w: 442, h: 192, box: [12, 12, 418, 168], center: [219.3, 99.4] },
  praise_4_en: { w: 555, h: 192, box: [12, 12, 531, 168], center: [277.5, 96.0] },
  praise_clear_en: { w: 443, h: 192, box: [12, 12, 419, 168], center: [217.0, 99.7] },
  praise_tutorial_en: { w: 703, h: 192, box: [12, 12, 679, 168], center: [345.4, 101.7] },
  new_record_en: { w: 343, h: 132, box: [12, 12, 319, 108], center: [170.3, 67.1] },
  combo_label_en: { w: 252, h: 132, box: [12, 12, 228, 108], center: [124.3, 70.5] },
} as const;
export type PraiseSprite = keyof typeof PRAISE_SPRITES;

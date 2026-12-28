// Reading a nutrition label from a photo's text (frozen round 2 rules; see parse.ts).
export { parseLabel, type LabelOptions, type LabelResult } from './parse';
export { readLabel, type LabelReading } from './reading';
export type { LabelNutrient, LabelPass, LabelPoint, LabelQuad, LabelTextLine, LabelWord } from './text';

// The photo's numbers, handed from "Photograph the label" to Create a food (route params carry only small strings).
// In memory only, and taken once: a form opened later, or reopened, starts empty.
import type { LabelDraft } from './label-flow';

let draft: LabelDraft | null = null;

export const setLabelDraft = (d: LabelDraft | null): void => {
  draft = d;
};
export const takeLabelDraft = (): LabelDraft | null => {
  const d = draft;
  draft = null;
  return d;
};

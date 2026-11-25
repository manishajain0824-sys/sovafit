// Build 13: a weight_per_side weight is PER DUMBBELL, and the client app says "35 lb each" / "LB EACH" (the coach site
// keeps its own wording until its change lands). Next build: a converted weight reads rounded (35 lb in kg is "16 kg",
// display only; the coach site keeps "15.9 kg"). Imported for its effect by the root layout and the modules that word
// weights, so screens and unit tests read the same.
import { setPerSideWording, setWeightDisplayRounding } from '@caltracker/shared';

setPerSideWording('each');
setWeightDisplayRounding(true);

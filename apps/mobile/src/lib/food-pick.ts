// The food chosen on Add food, handed to its detail screen (route params carry only small strings, not a food).
import type { LoggableFood } from '@caltracker/shared';

let picked: LoggableFood | null = null;

export const setPickedFood = (food: LoggableFood | null): void => {
  picked = food;
};
export const getPickedFood = (): LoggableFood | null => picked;

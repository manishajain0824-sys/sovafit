import { describe, expect, it } from 'vitest';
import { currentTab, isLibraryPath, isNutritionPath } from './tab-bar-model';

describe('currentTab', () => {
  it('marks the tab whose page (or a page below it) is open', () => {
    expect(currentTab('/home')).toBe('home');
    expect(currentTab('/clients')).toBe('clients');
    expect(currentTab('/clients/abc/body')).toBe('clients');
    expect(currentTab('/messages')).toBe('messages');
    expect(currentTab('/messages/abc')).toBe('messages');
  });
  it('marks Library for workouts, exercises, programs, calculators and the planner, detail pages included', () => {
    for (const path of ['/workouts', '/workouts/new', '/exercises', '/exercises/1', '/programs', '/programs/p1', '/calculators', '/calculators/body-fat', '/planner']) {
      expect(currentTab(path)).toBe('library');
      expect(isLibraryPath(path)).toBe(true);
    }
  });
  it('marks More for the pages that live in the More sheet', () => {
    for (const path of ['/nutrition', '/nutrition/recipes', '/nutrition/recipes/abc', '/meals', '/activity', '/community', '/plans', '/profile', '/help', '/assessments', '/assessments/corrective/templates', '/assessments/forms/abc']) {
      expect(currentTab(path)).toBe('more');
    }
  });
  it('Nutrition covers its own pages and the Meals tab (/meals), and nothing that only starts the same', () => {
    for (const path of ['/nutrition', '/nutrition/recipes', '/nutrition/plans', '/meals', '/meals/new', '/meals/abc/edit']) expect(isNutritionPath(path)).toBe(true);
    for (const path of ['/mealsx', '/nutritional', '/home']) expect(isNutritionPath(path)).toBe(false);
  });
  it('no longer counts Corrective and Forms as Library (they moved to Assessments)', () => {
    expect(isLibraryPath('/assessments/corrective')).toBe(false);
    expect(isLibraryPath('/assessments/forms')).toBe(false);
  });
  it('marks nothing elsewhere, and does not match a prefix of another word', () => {
    expect(currentTab('/assign')).toBeNull();
    expect(currentTab('/homework')).toBeNull();
    expect(currentTab('/programsx')).toBeNull();
    expect(isLibraryPath('/clients')).toBe(false);
    expect(currentTab('/')).toBeNull();
  });
});

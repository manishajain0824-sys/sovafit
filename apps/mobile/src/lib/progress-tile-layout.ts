/**
 * Layout of the You-tab PROGRESS grid (six tiles, two per row). Tiles in a row share one height: the grid is a wrapping
 * row (children stretch to the tallest tile in their row), each tile's Pressable is a column that lets its card fill it
 * (`flex: 1`), so the card, and its accent bottom bar, always reach the bottom of the row. No colours here (tokens live in Card).
 */
export const PROGRESS_GRID_STYLE = { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'stretch' } as const;
export const PROGRESS_TILE_STYLE = { flexBasis: '47%', flexGrow: 1, flexDirection: 'column' } as const;
export const PROGRESS_TILE_CARD_STYLE = { flex: 1, minHeight: 112 } as const;

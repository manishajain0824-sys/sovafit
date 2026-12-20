/**
 * Layout of the You-tab PROGRESS grid (six tiles, two per row). Tiles in a row share one height: the grid is a wrapping
 * row (children stretch to the tallest tile in their row), each tile's Pressable is a column that lets its card fill it
 * (`flex: 1`), so the card, and its accent bottom bar, always reach the bottom of the row. No colours here (tokens live in Card).
 */
export const PROGRESS_GRID_STYLE = { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'stretch' } as const;
export const PROGRESS_TILE_STYLE = { flexBasis: '47%', flexGrow: 1, flexDirection: 'column' } as const;
export const PROGRESS_TILE_CARD_STYLE = { flex: 1, minHeight: 112 } as const;
/**
 * The Metrics tile's content block sits in the vertical middle (still left-aligned), so the spare height beside a
 * taller tile is shared top and bottom (MJ, 19 Dec: Metrics only; every other tile keeps its content at the top).
 * The tile's bottom line is drawn absolutely, so it stays put.
 */
export const CENTRED_TILES: ReadonlySet<string> = new Set(['metrics']);
export const progressTileCardStyle = (key: string) =>
  CENTRED_TILES.has(key) ? ({ ...PROGRESS_TILE_CARD_STYLE, justifyContent: 'center' } as const) : PROGRESS_TILE_CARD_STYLE;

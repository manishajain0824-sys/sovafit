import { describe, expect, it } from 'vitest';
import { parsePacketMap } from './packet-serving';

describe('parsePacketMap', () => {
  it('reads a saved map and drops anything odd', () => {
    expect(parsePacketMap('{"a":34,"b":-1,"c":"x","d":9000}')).toEqual({ a: 34 });
    expect(parsePacketMap('[1]')).toEqual({});
    expect(parsePacketMap('nope')).toEqual({});
    expect(parsePacketMap(null)).toEqual({});
  });
});

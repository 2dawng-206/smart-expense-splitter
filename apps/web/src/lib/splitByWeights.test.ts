import { describe, expect, it } from 'vitest';
import { splitByWeights as serverSplit } from '../../../api/src/domain/splitByWeights';
import { splitByWeights } from './splitByWeights';

function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('splitByWeights (bản xem trước ở trình duyệt)', () => {
  it('100 chia 3 => 34/33/33, phần dư vào người đầu theo memberId', () => {
    expect(splitByWeights(100, ['c', 'b', 'a'].map((memberId) => ({ memberId, weight: 1 }))).map((r) => [r.memberId, r.owedAmount])).toEqual([['a', 34], ['b', 33], ['c', 33]]);
  });

  it('LUÔN trùng khớp từng đồng với thuật toán của server (3000 ca ngẫu nhiên)', () => {
    const rand = rng(2026);
    for (let i = 0; i < 3000; i++) {
      const n = 1 + Math.floor(rand() * 15);
      const total = 1 + Math.floor(rand() * 10_000_000_000);
      const members = Array.from({ length: n }, (_, k) => ({ memberId: `id-${String(k).padStart(2, '0')}`, weight: 1 + Math.floor(rand() * 1000) }));
      expect(splitByWeights(total, members)).toEqual(serverSplit(total, members));
    }
  });

  it('dữ liệu sai bị từ chối', () => {
    expect(() => splitByWeights(0, [{ memberId: 'a', weight: 1 }])).toThrow(RangeError);
    expect(() => splitByWeights(10, [])).toThrow(RangeError);
  });
});

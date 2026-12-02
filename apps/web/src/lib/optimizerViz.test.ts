import { describe, expect, it } from 'vitest';
import { optimizeTransfers, solveGreedy } from '../../../api/src/domain/settleOptimizer';
import { COUNTEREXAMPLE, analyzeOptimization, greedyTransfers } from './optimizerViz';
import type { BalanceMember, SuggestedTransfer } from './types';

const member = (memberId: string, effectiveNet: number): BalanceMember => ({
  memberId, displayName: `Tên ${memberId}`, isActive: true, isVirtual: false, isMe: false, canReceiveQr: false, net: effectiveNet, effectiveNet,
});
const toSuggested = (ts: { fromMemberId: string; toMemberId: string; amount: number }[]): SuggestedTransfer[] =>
  ts.map((t) => ({ from: { memberId: t.fromMemberId, displayName: t.fromMemberId }, to: { memberId: t.toMemberId, displayName: t.toMemberId }, amount: t.amount }));

describe('case phản chứng trong phần giải thích: +5, +4, -4, -3, -2', () => {
  it('Greedy ra 4 lệnh', () => {
    expect(greedyTransfers(COUNTEREXAMPLE)).toEqual([
      { from: 'C', to: 'A', amount: 4 },
      { from: 'D', to: 'B', amount: 3 },
      { from: 'E', to: 'A', amount: 1 },
      { from: 'E', to: 'B', amount: 1 },
    ]);
  });

  it('phân tích kết quả DP của server: 2 nhóm độc lập {B,C} và {A,D,E}, 3 lệnh, Greedy cần 4', () => {
    const members = COUNTEREXAMPLE.map((e) => member(e.id, e.amount));
    const dp = optimizeTransfers(members.map((m) => ({ memberId: m.memberId, amount: m.effectiveNet })));
    const a = analyzeOptimization(members, toSuggested(dp.transfers));
    expect(a).toMatchObject({ n: 5, optimalCount: 3, greedyCount: 4, states: 32 });
    expect(a.groups).toHaveLength(2);
    expect(a.groups.map((g) => g.members.map((m) => m.id).sort())).toEqual(expect.arrayContaining([['B', 'C'], ['A', 'D', 'E']]));
    // mỗi nhóm k người cần đúng k-1 lệnh, tổng số dư mỗi nhóm = 0
    for (const g of a.groups) {
      expect(g.transfers).toHaveLength(g.members.length - 1);
      expect(g.members.reduce((s, m) => s + m.amount, 0)).toBe(0);
    }
  });
});

describe('đối chiếu với server', () => {
  function rng(seed: number) {
    return () => {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it('Greedy ở trình duyệt cho đúng dãy giao dịch như Greedy của server (500 ca)', () => {
    const rand = rng(77);
    for (let c = 0; c < 500; c++) {
      const n = 2 + Math.floor(rand() * 12);
      const amounts = Array.from({ length: n - 1 }, () => Math.floor(rand() * 41) - 20);
      amounts.push(-amounts.reduce((a, b) => a + b, 0));
      const entries = amounts.map((amount, i) => ({ id: `m${String(i).padStart(2, '0')}`, name: '', amount })).filter((e) => e.amount !== 0);
      const server = solveGreedy(entries.map((e) => ({ memberId: e.id, amount: e.amount }))).map((t) => ({ from: t.fromMemberId, to: t.toMemberId, amount: t.amount }));
      expect(greedyTransfers(entries)).toEqual(server);
    }
  });

  it('số lệnh = n - số nhóm độc lập với kết quả DP ngẫu nhiên', () => {
    const rand = rng(5);
    for (let c = 0; c < 200; c++) {
      const n = 2 + Math.floor(rand() * 9);
      const amounts = Array.from({ length: n - 1 }, () => Math.floor(rand() * 31) - 15);
      amounts.push(-amounts.reduce((a, b) => a + b, 0));
      const members = amounts.map((a, i) => member(`m${i}`, a));
      const dp = optimizeTransfers(members.map((m) => ({ memberId: m.memberId, amount: m.effectiveNet })));
      const a = analyzeOptimization(members, toSuggested(dp.transfers));
      expect(a.optimalCount).toBe(a.n - a.groups.length);
      expect(a.greedyCount).toBeGreaterThanOrEqual(a.optimalCount);
    }
  });
});

describe('analyzeOptimization — biên', () => {
  it('không còn ai nợ: không nhóm, không lệnh', () => {
    expect(analyzeOptimization([member('a', 0), member('b', 0)], [])).toMatchObject({ n: 0, groups: [], optimalCount: 0, greedyCount: 0, states: 1 });
  });
  it('bỏ qua người có số dư 0', () => {
    const a = analyzeOptimization([member('a', 10), member('b', -10), member('z', 0)], toSuggested([{ fromMemberId: 'b', toMemberId: 'a', amount: 10 }]));
    expect(a.n).toBe(2);
    expect(a.groups).toHaveLength(1);
  });
});

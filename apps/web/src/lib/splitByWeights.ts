/**
 * Bản sao của `apps/api/src/domain/splitByWeights.ts` dùng để XEM TRƯỚC phần chia ngay khi gõ.
 * Kết quả cuối cùng luôn do server tính; test `splitByWeights.test.ts` đối chiếu ngẫu nhiên với bản của server
 * để hai bên không bao giờ lệch nhau dù chỉ 1 đồng.
 */
export interface WeightedMember {
  memberId: string;
  weight: number;
}

export interface SplitResult {
  memberId: string;
  weight: number;
  owedAmount: number;
}

export function splitByWeights(total: number, members: readonly WeightedMember[]): SplitResult[] {
  if (!Number.isSafeInteger(total) || total < 1) throw new RangeError('Tổng tiền không hợp lệ');
  if (members.length === 0) throw new RangeError('Danh sách chia rỗng');

  // Sắp xếp theo memberId bằng toán tử `<` (KHÔNG localeCompare)
  const sorted = [...members].sort((a, b) => (a.memberId < b.memberId ? -1 : a.memberId > b.memberId ? 1 : 0));
  const totalWeight = sorted.reduce((acc, m) => acc + m.weight, 0);

  const base = sorted.map((m) => {
    const product = total * m.weight;
    return (product - (product % totalWeight)) / totalWeight;
  });
  const remainder = total - base.reduce((acc, v) => acc + v, 0);
  return sorted.map((m, i) => ({ memberId: m.memberId, weight: m.weight, owedAmount: base[i]! + (i < remainder ? 1 : 0) }));
}

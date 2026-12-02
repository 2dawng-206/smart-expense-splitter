import { COUNTEREXAMPLE, analyzeOptimization, greedyTransfers } from '../lib/optimizerViz';
import { formatVnd } from '../lib/format';
import type { Balances } from '../lib/types';

const money = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + formatVnd(Math.abs(n));

/** Giải thích trực quan vì sao gợi ý chuyển tiền ít lệnh nhất (Bitmask DP) và so sánh với Greedy. */
export function OptimizationExplainer({ data, dpThresholdHint = 18 }: { data: Balances; dpThresholdHint?: number }) {
  const a = analyzeOptimization(data.members, data.suggestedTransfers);
  const isDp = data.algorithm === 'DP';
  const saved = a.greedyCount - a.optimalCount;

  if (a.n === 0) {
    return <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">Mọi người đã cân bằng — không cần chuyển tiền thêm 🎉</p>;
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Người còn số dư" value={a.n} />
        <Stat label="Nhóm độc lập" value={a.groups.length} />
        <Stat label={isDp ? 'Lệnh tối ưu (DP)' : 'Lệnh (Greedy)'} value={a.optimalCount} accent />
        <Stat label="Nếu chỉ dùng Greedy" value={a.greedyCount} />
      </div>

      {isDp ? (
        saved > 0 ? (
          <p className="rounded-lg bg-emerald-50 p-2 text-sm text-emerald-800">Bitmask DP tiết kiệm được <b>{saved}</b> lệnh chuyển tiền so với Greedy.</p>
        ) : (
          <p className="rounded-lg bg-slate-50 p-2 text-sm text-slate-700">Với nhóm này Greedy cũng ra số lệnh bằng DP; DP đảm bảo không thể ít hơn nữa.</p>
        )
      ) : (
        <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">
          Nhóm có hơn {dpThresholdHint} người còn số dư nên dùng Greedy (nhanh, O(n log n)) — <b>không đảm bảo</b> ít lệnh nhất.
        </p>
      )}

      <ol className="space-y-3 text-sm text-slate-700">
        <li>
          <b>1. Chỉ xét người còn số dư.</b> Dùng <code>effective_net</code> (đã tính các khoản đang chờ xác nhận), bỏ người bằng 0 → <b>n = {a.n}</b>.
        </li>
        <li>
          <b>2. Tìm cách tách thành nhiều nhóm độc lập có tổng bằng 0.</b> Mỗi nhóm tự tất toán nội bộ, không cần ai bên ngoài. Bitmask DP xét <b>2<sup>{a.n}</sup> = {a.states.toLocaleString('vi-VN')}</b> tập con
          (độ phức tạp O(n·2<sup>n</sup>)) để tìm cách tách ra <i>nhiều nhóm nhất</i>.
        </li>
        <li>
          <b>3. Nhóm k người chỉ cần k − 1 lệnh.</b> Tổng lệnh = n − số nhóm = {a.n} − {a.groups.length} = <b>{a.n - a.groups.length}</b>
          {isDp ? '' : ' (nếu tách tối ưu)'}.
        </li>
      </ol>

      <div className="space-y-2">
        {a.groups.map((g, i) => (
          <div key={g.members.map((m) => m.id).join('|')} className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="mb-2 flex items-center justify-between text-sm">
              <b>Nhóm {i + 1}</b>
              <span className="text-slate-500">
                {g.members.length} người · {g.transfers.length} lệnh · tổng = {g.members.reduce((s, m) => s + m.amount, 0)}
              </span>
            </div>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {g.members.map((m) => (
                <span key={m.id} className={`rounded-full px-2 py-0.5 text-xs ${m.amount > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'}`}>
                  {m.name} {money(m.amount)}
                </span>
              ))}
            </div>
            <ul className="space-y-1 text-sm">
              {g.transfers.map((t) => (
                <li key={`${t.from.memberId}-${t.to.memberId}`}>
                  <b>{t.from.displayName}</b> → <b>{t.to.displayName}</b>: {formatVnd(t.amount)}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <Counterexample />
    </div>
  );
}

const Stat = ({ label, value, accent }: { label: string; value: number; accent?: boolean }) => (
  <div className={`rounded-xl border p-3 text-center ${accent ? 'border-emerald-300 bg-emerald-50' : 'border-slate-200 bg-white'}`}>
    <div className="text-2xl font-bold">{value}</div>
    <div className="text-xs text-slate-500">{label}</div>
  </div>
);

/** Ví dụ kinh điển cho thấy Greedy không tối ưu: +5, +4, −4, −3, −2. */
function Counterexample() {
  const greedy = greedyTransfers(COUNTEREXAMPLE);
  return (
    <details className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
      <summary className="cursor-pointer font-medium text-emerald-700">Vì sao không chỉ dùng Greedy? (ví dụ +5, +4, −4, −3, −2)</summary>
      <div className="mt-2 space-y-2">
        <p>
          Số dư: A <b>+5</b>, B <b>+4</b>, C <b>−4</b>, D <b>−3</b>, E <b>−2</b>.
        </p>
        <div>
          <b>Greedy</b> (ghép lớn nhất với lớn nhất) cần <b className="text-red-600">{greedy.length} lệnh</b>:
          <ul className="ml-4 list-disc">
            {greedy.map((t) => (
              <li key={`${t.from}${t.to}`}>
                {t.from} → {t.to}: {t.amount}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <b>Bitmask DP</b> nhận ra có 2 nhóm độc lập <code>{'{B, C}'}</code> (4 − 4 = 0) và <code>{'{A, D, E}'}</code> (5 − 3 − 2 = 0) nên chỉ cần <b className="text-emerald-700">3 lệnh</b>: C → B: 4, D → A: 3, E → A: 2.
        </div>
      </div>
    </details>
  );
}

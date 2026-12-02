import { formatVnd } from '../lib/format';
import { useBalances } from '../lib/queries';
import type { BalanceMember } from '../lib/types';
import { OptimizationExplainer } from './OptimizationExplainer';

const money = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + formatVnd(Math.abs(n));
const tone = (n: number) => (n > 0 ? 'text-emerald-700' : n < 0 ? 'text-red-600' : 'text-slate-500');

/** Thanh phân kỳ: dương sang phải (xanh), âm sang trái (đỏ), độ dài theo giá trị lớn nhất. */
function Bar({ value, max, strong }: { value: number; max: number; strong?: boolean }) {
  const pct = max === 0 ? 0 : Math.min(50, (Math.abs(value) / max) * 50);
  const color = value >= 0 ? (strong ? 'bg-emerald-500' : 'bg-emerald-200') : strong ? 'bg-red-500' : 'bg-red-200';
  return (
    <div className="relative h-2.5 flex-1 rounded bg-slate-100" aria-hidden>
      <div className="absolute inset-y-0 left-1/2 w-px bg-slate-300" />
      <div className={`absolute inset-y-0 rounded ${color}`} style={value >= 0 ? { left: '50%', width: `${pct}%` } : { right: '50%', width: `${pct}%` }} />
    </div>
  );
}

function MemberRow({ m, max }: { m: BalanceMember; max: number }) {
  const pending = m.effectiveNet - m.net;
  return (
    <li className="rounded-xl border border-slate-200 bg-white p-3">
      <div className="mb-1 flex items-center justify-between text-sm">
        <span className="font-medium">
          {m.displayName}
          {m.isMe && <span className="ml-1.5 rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">Bạn</span>}
          {m.isVirtual && <span className="ml-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Ảo</span>}
          {!m.isActive && <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">Đã ẩn</span>}
        </span>
      </div>
      <div className="space-y-1 text-xs">
        <div className="flex items-center gap-2">
          <span className="w-24 shrink-0 text-slate-500">Đã chốt (net)</span>
          <Bar value={m.net} max={max} />
          <span className={`w-28 shrink-0 text-right font-medium ${tone(m.net)}`}>{money(m.net)}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-24 shrink-0 text-slate-500">Dự kiến (effective)</span>
          <Bar value={m.effectiveNet} max={max} strong />
          <span className={`w-28 shrink-0 text-right font-semibold ${tone(m.effectiveNet)}`}>{money(m.effectiveNet)}</span>
        </div>
      </div>
      {pending !== 0 && (
        <p className="mt-1.5 text-xs text-amber-700">
          ⏳ {money(pending)} đang chờ xác nhận / tranh chấp — chưa tính vào số dư chốt, nhưng đã được trừ khi gợi ý chuyển tiền.
        </p>
      )}
    </li>
  );
}

/** Tab Số dư: net vs effective_net từng người + giải thích phương án tối ưu giao dịch. */
export function BalancesTab({ groupId }: { groupId: string }) {
  const q = useBalances(groupId);
  if (q.isPending) return <p className="p-4 text-slate-500">Đang tính số dư…</p>;
  if (q.error) return <p className="p-4 text-red-600">{q.error.message}</p>;

  const { members } = q.data;
  const max = Math.max(0, ...members.flatMap((m) => [Math.abs(m.net), Math.abs(m.effectiveNet)]));
  const sumNet = members.reduce((s, m) => s + m.net, 0);
  const sumEff = members.reduce((s, m) => s + m.effectiveNet, 0);

  return (
    <div className="space-y-6">
      <section aria-labelledby="bal" className="space-y-2">
        <h2 id="bal" className="text-base font-semibold">Số dư từng người</h2>
        <details className="rounded-xl bg-sky-50 p-3 text-sm text-sky-900">
          <summary className="cursor-pointer font-medium">Net và effective_net khác nhau thế nào?</summary>
          <ul className="mt-2 list-inside list-disc space-y-1">
            <li>
              <b>Số dương</b> = đang được nợ (sẽ nhận tiền), <b>số âm</b> = đang nợ (cần trả). Không lưu sẵn: luôn tính lại từ hóa đơn và các khoản đã thanh toán.
            </li>
            <li>
              <b>net (đã chốt)</b> = đã trả − phần phải chịu, chỉ trừ các khoản thanh toán <b>đã được người nhận xác nhận</b>.
            </li>
            <li>
              <b>effective_net (dự kiến)</b> = net + các khoản <b>đang chờ xác nhận hoặc tranh chấp</b>. Dùng để gợi ý chuyển tiền, tránh bắt bạn trả lại tiền bạn vừa chuyển.
            </li>
          </ul>
        </details>
        <ul className="space-y-2">
          {members.map((m) => (
            <MemberRow key={m.memberId} m={m} max={max} />
          ))}
        </ul>
        <p className={`text-xs ${sumNet === 0 && sumEff === 0 ? 'text-emerald-700' : 'font-semibold text-red-600'}`}>
          {sumNet === 0 && sumEff === 0 ? '✓ Tổng net = 0 và tổng effective_net = 0 (tiền không tự sinh ra hay mất đi)' : '⚠ Tổng số dư khác 0 — dữ liệu có vấn đề, hãy báo cho Admin'}
        </p>
      </section>

      <section aria-labelledby="opt" className="space-y-2">
        <h2 id="opt" className="text-base font-semibold">Phương án chuyển tiền tối ưu</h2>
        <OptimizationExplainer data={q.data} />
      </section>
    </div>
  );
}

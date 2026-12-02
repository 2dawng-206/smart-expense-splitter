import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '../lib/auth';
import type { Balances, Settlement } from '../lib/types';
import { SettleTab } from './SettleTab';

const G = 'group-1';
const party = (memberId: string, isMe = false) => ({ memberId, displayName: memberId.toUpperCase(), isVirtual: false, isMe });

const balances: Balances = {
  algorithm: 'DP',
  members: [
    { memberId: 'me', displayName: 'ME', isActive: true, isVirtual: false, isMe: true, canReceiveQr: true, net: 0, effectiveNet: 0 },
    { memberId: 'a', displayName: 'A', isActive: true, isVirtual: false, isMe: false, canReceiveQr: true, net: 0, effectiveNet: 0 },
    { memberId: 'b', displayName: 'B', isActive: true, isVirtual: false, isMe: false, canReceiveQr: false, net: 0, effectiveNet: 0 },
  ],
  suggestedTransfers: [
    { from: { memberId: 'me', displayName: 'ME' }, to: { memberId: 'a', displayName: 'A' }, amount: 100000 },
    { from: { memberId: 'b', displayName: 'B' }, to: { memberId: 'me', displayName: 'ME' }, amount: 250000 },
  ],
};

const incoming: Settlement = {
  id: 's1', status: 'PENDING', method: 'CASH', amount: 50000, referenceCode: null, proofImageUrl: null, statusReason: null,
  createdAt: '2026-12-01T00:00:00Z', submittedAt: '2026-12-01T00:00:00Z', confirmedAt: null, overdue: true,
  payer: party('b'), receiver: party('me', true), actions: ['CONFIRM', 'DISPUTE', 'REJECT'], payment: null,
};
const draft: Settlement = {
  ...incoming, id: 's2', status: 'AWAITING_PROOF', method: 'QR', referenceCode: 'SESABC123', overdue: false, amount: 70000,
  payer: party('me', true), receiver: party('a'), actions: ['SUBMIT_PROOF', 'CANCEL'],
};

function render(settlements: Settlement[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  qc.setQueryData(['balances', G], balances);
  qc.setQueryData(['settlements', G], settlements);
  return renderToString(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <SettleTab groupId={G} />
      </AuthProvider>
    </QueryClientProvider>,
  );
}
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&quot;/g, "'").replace(/\s+/g, ' ');

describe('SettleTab — 2 khối', () => {
  const html = text(render([incoming, draft]));

  it('có đủ 2 khối "Bạn cần trả" và "Bạn cần nhận"', () => {
    expect(html).toContain('Bạn cần trả');
    expect(html).toContain('Bạn cần nhận');
    expect(html.indexOf('Bạn cần trả')).toBeLessThan(html.indexOf('Bạn cần nhận'));
  });

  it('khối cần trả: gợi ý + nút Thanh toán, bản nháp QR có "Tải chứng từ" và "Hủy"', () => {
    const owe = html.slice(html.indexOf('Bạn cần trả'), html.indexOf('Bạn cần nhận'));
    expect(owe).toContain('100.000');
    expect(owe).toContain('Thanh toán');
    expect(owe).toContain('Chờ chứng từ');
    expect(owe).toContain('Tải chứng từ');
    expect(owe).toContain('Hủy');
    expect(owe).not.toContain('Đã nhận tiền');
  });

  it('khối cần nhận: gợi ý sẽ nhận + nút Đã nhận tiền / Chưa thấy tiền / Từ chối + nhãn quá 24h', () => {
    const recv = html.slice(html.indexOf('Bạn cần nhận'));
    expect(recv).toContain('250.000');
    expect(recv).toContain('Đã nhận tiền');
    expect(recv).toContain('Chưa thấy tiền');
    expect(recv).toContain('Từ chối');
    expect(recv).toContain('Chờ xác nhận quá 24h');
    expect(recv).not.toContain('Tải chứng từ');
  });

  it('không có giao dịch: hiện trạng thái rỗng cho khối chưa có dữ liệu', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    qc.setQueryData(['balances', G], { ...balances, suggestedTransfers: [] });
    qc.setQueryData(['settlements', G], []);
    const empty = text(renderToString(<QueryClientProvider client={qc}><AuthProvider><SettleTab groupId={G} /></AuthProvider></QueryClientProvider>));
    expect(empty).toContain('Bạn không còn khoản nào cần trả');
    expect(empty).toContain('Chưa có khoản nào đang chờ bạn nhận');
  });
});

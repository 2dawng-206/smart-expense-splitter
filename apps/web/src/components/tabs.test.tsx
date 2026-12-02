import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AuthContext } from '../lib/auth';
import type { Balances, Claim, Expense, GroupDetail, Member, User } from '../lib/types';
import { BalancesTab } from './BalancesTab';
import { ExpenseFormDialog } from './ExpenseFormDialog';
import { ExpensesTab } from './ExpensesTab';
import { MembersTab } from './MembersTab';

const G = 'g1';
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&quot;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const user: User = { id: 'u', email: 'me@x.com', fullName: 'Tôi', avatarUrl: null, bankCode: null, bankAccountNumber: null };

function render(ui: ReactNode, seed: [unknown[], unknown][] = [], authed = true) {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  for (const [key, data] of seed) qc.setQueryData(key, data);
  return text(
    renderToString(
      <QueryClientProvider client={qc}>
        <AuthContext.Provider value={{ state: authed ? { status: 'authed', user } : { status: 'loading' }, setUser: () => undefined, logout: async () => undefined }}>
          <MemoryRouter>{ui}</MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    ),
  );
}
// Lấy phần HTML thô (để kiểm tra thuộc tính disabled)
function renderRaw(ui: ReactNode, seed: [unknown[], unknown][] = []) {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  for (const [key, data] of seed) qc.setQueryData(key, data);
  return renderToString(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={{ state: { status: 'authed', user }, setUser: () => undefined, logout: async () => undefined }}>
        <MemoryRouter>{ui}</MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

/** Nút có nhãn `label` đang bị vô hiệu hóa không? (không nhầm với class Tailwind `disabled:...`) */
function disabledStates(raw: string, label: string): boolean[] {
  const re = new RegExp(`<button([^>]*)>${label.replace(/[+]/g, '\\$&')}</button>`, 'g');
  return [...raw.matchAll(re)].map((m) => /\sdisabled(=""|\s|$)/.test(m[1]!));
}

const mem = (id: string, displayName: string, over: Partial<Member> = {}): Member => ({ id, displayName, role: 'MEMBER', isActive: true, isVirtual: false, isMe: false, avatarUrl: null, ...over });
const group = (over: Partial<GroupDetail> = {}): GroupDetail => ({
  id: G, name: 'Nhà trọ', status: 'ACTIVE', createdAt: '2026-12-01T00:00:00Z', myMemberId: 'm-me', myRole: 'ADMIN',
  invite: { code: 'abc123def456abc123def456abc123de', expiresAt: '2026-12-09T00:00:00Z' },
  members: [mem('m-me', 'Tôi', { isMe: true, role: 'ADMIN' }), mem('m-b', 'Bình'), mem('m-v', 'Nam', { isVirtual: true }), mem('m-h', 'Cũ', { isActive: false })],
  ...over,
});

// --------------------------------------------------------------------------------------------
describe('BalancesTab', () => {
  const balances = (over: Partial<Balances> = {}): Balances => ({
    algorithm: 'DP',
    members: ['A', 'B', 'C', 'D', 'E'].map((id, i) => ({ memberId: id, displayName: `Người ${id}`, isActive: true, isVirtual: false, isMe: id === 'A', canReceiveQr: false, net: [5, 4, -4, -3, -2][i]!, effectiveNet: [5, 4, -4, -3, -2][i]! })),
    suggestedTransfers: [
      { from: { memberId: 'C', displayName: 'Người C' }, to: { memberId: 'B', displayName: 'Người B' }, amount: 4 },
      { from: { memberId: 'D', displayName: 'Người D' }, to: { memberId: 'A', displayName: 'Người A' }, amount: 3 },
      { from: { memberId: 'E', displayName: 'Người E' }, to: { memberId: 'A', displayName: 'Người A' }, amount: 2 },
    ],
    ...over,
  });
  const html = (b: Balances) => render(<BalancesTab groupId={G} />, [[['balances', G], b]]);

  it('hiện net và effective_net của từng người, kèm kiểm tra tổng = 0', () => {
    const t = html(balances());
    expect(t).toContain('Đã chốt (net)');
    expect(t).toContain('Dự kiến (effective)');
    for (const n of ['Người A', 'Người B', 'Người C', 'Người D', 'Người E']) expect(t).toContain(n);
    expect(t).toContain('Tổng net = 0 và tổng effective_net = 0');
  });

  it('khoản đang chờ xác nhận (effective ≠ net) được giải thích', () => {
    const b = balances();
    b.members[0] = { ...b.members[0]!, net: 5, effectiveNet: 3 };
    b.members[1] = { ...b.members[1]!, net: 4, effectiveNet: 6 };
    expect(html(b)).toContain('đang chờ xác nhận / tranh chấp');
  });

  it('giải thích Bitmask DP trên case +5,+4,-4,-3,-2: 5 người, 2 nhóm độc lập, 3 lệnh, Greedy 4 lệnh, 32 trạng thái', () => {
    const t = html(balances());
    expect(t).toContain('Bitmask DP');
    expect(t).toContain('5 Người còn số dư');
    expect(t).toContain('2 Nhóm độc lập');
    expect(t).toContain('3 Lệnh tối ưu (DP)');
    expect(t).toContain('4 Nếu chỉ dùng Greedy');
    expect(t).toContain('tiết kiệm được 1 lệnh');
    expect(t).toContain('= 32 tập con');
    expect(t).toContain('Nhóm 1');
    expect(t).toContain('Nhóm 2');
    expect(t).toContain('Vì sao không chỉ dùng Greedy');
    expect(t).toContain('3 lệnh');
    expect(t).toContain('4 lệnh');
  });

  it('khi dùng Greedy (nhóm lớn) cảnh báo không đảm bảo tối ưu', () => {
    expect(html(balances({ algorithm: 'GREEDY' }))).toContain('không đảm bảo');
  });

  it('mọi người cân bằng => thông báo không cần chuyển tiền', () => {
    const b = balances({ suggestedTransfers: [] });
    b.members = b.members.map((m) => ({ ...m, net: 0, effectiveNet: 0 }));
    expect(html(b)).toContain('không cần chuyển tiền thêm');
  });

  it('tổng số dư khác 0 => cảnh báo dữ liệu có vấn đề', () => {
    const b = balances(); b.members[0] = { ...b.members[0]!, net: 6, effectiveNet: 6 };
    expect(html(b)).toContain('Tổng số dư khác 0');
  });

  it('đánh dấu thành viên đã ẩn / ảo', () => {
    const b = balances(); b.members[2] = { ...b.members[2]!, isActive: false, isVirtual: true };
    const t = html(b);
    expect(t).toContain('Đã ẩn');
    expect(t).toContain('Ảo');
  });
});

// --------------------------------------------------------------------------------------------
describe('ExpensesTab', () => {
  const exp = (over: Partial<Expense> = {}): Expense => ({
    id: 'e1', title: 'Tiền điện tháng 11', totalAmount: 900000, splitType: 'SHARE', receiptImageUrl: 'https://res.cloudinary.com/x/receipt.jpg', version: 2,
    createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', createdByMe: true, locked: false,
    paidBy: { id: 'm-me', displayName: 'Tôi', isActive: true },
    splits: [{ memberId: 'm-me', displayName: 'Tôi', isActive: true, shareWeight: 2, owedAmount: 600000 }, { memberId: 'm-b', displayName: 'Bình', isActive: true, shareWeight: 1, owedAmount: 300000 }],
    ...over,
  });
  const seed = (list: Expense[], next: string | null = null): [unknown[], unknown][] => [[['expenses', G], { pages: [{ expenses: list, nextCursor: next }], pageParams: [undefined] }]];

  it('hiện danh sách: tiêu đề, tổng tiền, người trả, cách chia, chi tiết từng người, ảnh gốc', () => {
    const t = render(<ExpensesTab group={group()} />, seed([exp()]));
    expect(t).toContain('Tiền điện tháng 11');
    expect(t).toContain('900.000 ₫');
    expect(t).toContain('Tôi trả');
    expect(t).toContain('Theo tỷ trọng');
    expect(t).toContain('600.000 ₫');
    expect(t).toMatch(/×\s*2/);
    expect(t).toContain('+ Thêm hóa đơn');
  });
  it('danh sách rỗng có hướng dẫn', () => {
    expect(render(<ExpensesTab group={group()} />, seed([]))).toContain('Chưa có hóa đơn nào');
  });
  it('hóa đơn có thành viên bị ẩn: hiện biển báo khóa và vô hiệu hóa Sửa/Xóa', () => {
    const raw = renderRaw(<ExpensesTab group={group()} />, seed([exp({ locked: true })]));
    expect(text(raw)).toContain('không thể sửa hoặc xóa');
    expect(disabledStates(raw, 'Sửa')).toEqual([true]);
    expect(disabledStates(raw, 'Xóa')).toEqual([true]);
  });
  it('hóa đơn bình thường: Sửa/Xóa dùng được', () => {
    const raw = renderRaw(<ExpensesTab group={group()} />, seed([exp()]));
    expect(disabledStates(raw, 'Sửa')).toEqual([false]);
    expect(disabledStates(raw, 'Xóa')).toEqual([false]);
    expect(disabledStates(raw, '+ Thêm hóa đơn')).toEqual([false]);
  });
  it('nhóm đã lưu trữ: không thêm/sửa được', () => {
    const raw = renderRaw(<ExpensesTab group={group({ status: 'ARCHIVED' })} />, seed([exp()]));
    expect(disabledStates(raw, '+ Thêm hóa đơn')).toEqual([true]);
    expect(disabledStates(raw, 'Sửa')).toEqual([true]);
  });
  it('còn trang sau => nút Xem thêm', () => {
    expect(render(<ExpensesTab group={group()} />, seed([exp()], 'e1'))).toContain('Xem thêm');
  });
});

describe('ExpenseFormDialog', () => {
  it('tạo mới: đủ 3 cách chia, danh sách thành viên đang hoạt động (không có người đã ẩn), upload ảnh', () => {
    const t = render(<ExpenseFormDialog group={group()} onClose={() => undefined} />);
    expect(t).toContain('Thêm hóa đơn');
    for (const s of ['Chia đều', 'Theo tỷ trọng', 'Số tiền cụ thể', 'Ai đã trả?', 'Chọn ảnh']) expect(t).toContain(s);
    for (const n of ['Tôi', 'Bình', 'Nam']) expect(t).toContain(n);
    expect(t).not.toContain('Cũ');
  });
  it('sửa hóa đơn: điền sẵn dữ liệu và xem trước phần chia theo tỷ trọng', () => {
    const e: Expense = {
      id: 'e1', title: 'Tiền điện', totalAmount: 90, splitType: 'SHARE', receiptImageUrl: null, version: 3, createdAt: '', updatedAt: '', createdByMe: true, locked: false,
      paidBy: { id: 'm-me', displayName: 'Tôi', isActive: true },
      splits: [{ memberId: 'm-me', displayName: 'Tôi', isActive: true, shareWeight: 2, owedAmount: 60 }, { memberId: 'm-b', displayName: 'Bình', isActive: true, shareWeight: 1, owedAmount: 30 }],
    };
    const raw = renderToString(
      <QueryClientProvider client={new QueryClient()}>
        <AuthContext.Provider value={{ state: { status: 'authed', user }, setUser: () => undefined, logout: async () => undefined }}>
          <ExpenseFormDialog group={group()} expense={e} onClose={() => undefined} />
        </AuthContext.Provider>
      </QueryClientProvider>,
    );
    const t = text(raw);
    expect(t).toContain('Sửa hóa đơn');
    expect(t).toContain('Lưu thay đổi');
    expect(raw).toContain('value="Tiền điện"');
    expect(raw).toContain('value="90"');
    expect(t).toContain('60 ₫'); // xem trước: 2/3 của 90
    expect(t).toContain('30 ₫');
  });
});

// --------------------------------------------------------------------------------------------
describe('MembersTab', () => {
  const claim = (over: Partial<Claim> = {}): Claim => ({ id: 'c1', status: 'PENDING', createdAt: '2026-12-01T00:00:00Z', target: { id: 'm-v', displayName: 'Nam' }, claimant: { fullName: 'Bình Nguyễn', email: 'binh@x.com', avatarUrl: null }, ...over });
  const claims = (list: Claim[]): [unknown[], unknown][] => [[['claims', G], list]];

  it('Admin: thấy link mời, tạo link mới, thêm thành viên ảo, duyệt claim, lưu trữ nhóm', () => {
    const raw = renderRaw(<MembersTab group={group()} />, claims([claim()]));
    const t = text(raw);
    expect(raw).toContain('placeholder="Thêm người chưa có tài khoản');
    expect(t).toContain('/join/abc123def456abc123def456abc123de');
    expect(t).toContain('Sao chép link');
    expect(t).toContain('Tạo link mới');
    expect(t).toContain('Yêu cầu chờ bạn duyệt');
    expect(t).toContain('Bình Nguyễn');
    expect(t).toMatch(/muốn nhận hồ sơ “\s*Nam\s*”/);
    expect(t).toContain('Duyệt');
    expect(t).toContain('Lưu trữ nhóm');
  });

  it('thành viên thường: không thấy link mời, không duyệt claim, không có quản trị; vẫn có nút "Đây là tôi" cho hồ sơ ảo', () => {
    const g = group({ myRole: 'MEMBER', invite: null, members: [mem('m-me', 'Tôi', { isMe: true }), mem('m-v', 'Nam', { isVirtual: true })] });
    const t = render(<MembersTab group={g} />, claims([]));
    expect(t).toContain('Chỉ Admin của nhóm xem và tạo được link mời');
    expect(t).not.toContain('Yêu cầu chờ bạn duyệt');
    expect(t).not.toContain('Quản trị nhóm');
    expect(t).toContain('Đây là tôi');
    expect(t).toContain('Rời nhóm');
    expect(t).not.toContain('Tạo link mới');
  });

  it('đang có claim chờ duyệt của chính mình: khóa nút "Đây là tôi" và hiện trạng thái', () => {
    const g = group({ myRole: 'MEMBER', invite: null, members: [mem('m-me', 'Tôi', { isMe: true }), mem('m-v', 'Nam', { isVirtual: true })] });
    const mine = claim({ claimant: { fullName: 'Tôi', email: 'me@x.com', avatarUrl: null } });
    const raw = renderRaw(<MembersTab group={g} />, claims([mine]));
    expect(disabledStates(raw, 'Đây là tôi')).toEqual([true]);
    expect(text(raw)).toContain('Chờ duyệt');
    expect(text(raw)).toContain('Yêu cầu của bạn');
  });

  it('phân loại thành viên: Bạn / Admin / Ảo, và liệt kê người đã ẩn', () => {
    const t = render(<MembersTab group={group()} />, claims([]));
    expect(t).toContain('Bạn');
    expect(t).toContain('Admin');
    expect(t).toContain('Ảo');
    expect(t).toContain('Đã ẩn/rời nhóm: Cũ');
  });

  it('nhóm đã lưu trữ: Admin thấy "Mở lại nhóm"', () => {
    expect(render(<MembersTab group={group({ status: 'ARCHIVED' })} />, claims([]))).toContain('Mở lại nhóm');
  });

  it('không có thành viên ảo: báo rõ', () => {
    const g = group({ members: [mem('m-me', 'Tôi', { isMe: true, role: 'ADMIN' })] });
    expect(render(<MembersTab group={g} />, claims([]))).toContain('Nhóm chưa có thành viên ảo nào');
  });
});

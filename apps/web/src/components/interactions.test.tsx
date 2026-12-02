// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { apiMock, compressMock } = vi.hoisted(() => ({ apiMock: vi.fn(), compressMock: vi.fn() }));
vi.mock('../lib/api', () => ({ api: apiMock, ApiError: class extends Error {}, refreshSession: vi.fn(), clearSession: vi.fn(), warmUpApi: vi.fn() }));
vi.mock('../lib/compressImage', () => ({ compressImage: compressMock }));

import { AuthContext } from '../lib/auth';
import type { Claim, GroupDetail, Member } from '../lib/types';
import { ExpenseFormDialog } from './ExpenseFormDialog';
import { MembersTab } from './MembersTab';

const mem = (id: string, displayName: string, over: Partial<Member> = {}): Member => ({ id, displayName, role: 'MEMBER', isActive: true, isVirtual: false, isMe: false, avatarUrl: null, ...over });
const group = (over: Partial<GroupDetail> = {}): GroupDetail => ({
  id: 'g1', name: 'Nhà trọ', status: 'ACTIVE', createdAt: '2026-12-01T00:00:00Z', myMemberId: 'm-me', myRole: 'ADMIN',
  invite: { code: 'a'.repeat(32), expiresAt: '2026-12-09T00:00:00Z' },
  members: [mem('m-me', 'Tôi', { isMe: true, role: 'ADMIN' }), mem('m-b', 'Bình'), mem('m-v', 'Nam', { isVirtual: true })],
  ...over,
});
const user = { id: 'u', email: 'me@x.com', fullName: 'Tôi', avatarUrl: null, bankCode: null, bankAccountNumber: null };

function wrap(ui: React.ReactNode, seed: [unknown[], unknown][] = []) {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false }, mutations: { retry: false } } });
  for (const [k, v] of seed) qc.setQueryData(k, v);
  return render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={{ state: { status: 'authed', user }, setUser: () => undefined, logout: async () => undefined }}>
        <MemoryRouter>{ui}</MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

const lastCall = (path: RegExp, method?: string) => apiMock.mock.calls.filter((c) => path.test(c[0]) && (!method || c[1]?.method === method)).at(-1);

beforeEach(() => {
  apiMock.mockReset();
  apiMock.mockResolvedValue({});
  compressMock.mockReset();
});
afterEach(cleanup);

describe('ExpenseFormDialog — tương tác thật', () => {
  it('chia đều: gõ tiêu đề + tổng, xem trước 34/33/33, gửi payload đúng', async () => {
    const u = userEvent.setup();
    wrap(<ExpenseFormDialog group={group()} onClose={() => undefined} />);

    await u.type(screen.getByPlaceholderText(/Ăn lẩu/), 'Ăn tối');
    const total = screen.getAllByRole('textbox')[1]!;
    await u.type(total, '100');
    // 100 / 3 người: người đầu theo memberId nhận phần dư
    expect(screen.getByText('34 ₫')).toBeTruthy();
    expect(screen.getAllByText('33 ₫')).toHaveLength(2);

    await u.click(screen.getByRole('button', { name: 'Thêm hóa đơn' }));
    await waitFor(() => expect(lastCall(/\/api\/groups\/g1\/expenses$/, 'POST')).toBeTruthy());
    expect(lastCall(/expenses$/, 'POST')![1].json).toEqual({
      title: 'Ăn tối', totalAmount: 100, paidByMemberId: 'm-me', receiptImageUrl: null, splitType: 'EQUAL',
      splits: [{ memberId: 'm-me' }, { memberId: 'm-b' }, { memberId: 'm-v' }],
    });
  });

  it('đổi người trả sang người khác: payload gửi đúng paidByMemberId', async () => {
    const u = userEvent.setup();
    wrap(<ExpenseFormDialog group={group()} onClose={() => undefined} />);
    await u.type(screen.getByPlaceholderText(/Ăn lẩu/), 'Đi chợ');
    await u.type(screen.getAllByRole('textbox')[1]!, '60');
    await u.selectOptions(screen.getByLabelText('Ai đã trả?'), 'm-b');
    await u.click(screen.getByRole('button', { name: 'Thêm hóa đơn' }));
    await waitFor(() => expect(lastCall(/expenses$/, 'POST')).toBeTruthy());
    expect(lastCall(/expenses$/, 'POST')![1].json.paidByMemberId).toBe('m-b');
  });

  it('bỏ chọn một người thì chỉ chia cho những người còn lại', async () => {
    const u = userEvent.setup();
    wrap(<ExpenseFormDialog group={group()} onClose={() => undefined} />);
    await u.type(screen.getByPlaceholderText(/Ăn lẩu/), 'Cà phê');
    await u.type(screen.getAllByRole('textbox')[1]!, '100');
    await u.click(screen.getByLabelText('Chia cho Nam'));
    expect(screen.getAllByText('50 ₫')).toHaveLength(2);
    await u.click(screen.getByRole('button', { name: 'Thêm hóa đơn' }));
    await waitFor(() => expect(lastCall(/expenses$/, 'POST')).toBeTruthy());
    expect(lastCall(/expenses$/, 'POST')![1].json.splits).toEqual([{ memberId: 'm-me' }, { memberId: 'm-b' }]);
  });

  it('theo tỷ trọng 2:1:1 của 100 => 50/25/25 và gửi weight', async () => {
    const u = userEvent.setup();
    wrap(<ExpenseFormDialog group={group()} onClose={() => undefined} />);
    await u.type(screen.getByPlaceholderText(/Ăn lẩu/), 'Tiền điện');
    await u.type(screen.getAllByRole('textbox')[1]!, '100');
    await u.click(screen.getByRole('radio', { name: 'Theo tỷ trọng' }));
    const weights = screen.getAllByLabelText('Tỷ trọng');
    await u.clear(weights[0]!);
    await u.type(weights[0]!, '2');
    expect(screen.getByText('50 ₫')).toBeTruthy();
    expect(screen.getAllByText('25 ₫')).toHaveLength(2);
    await u.click(screen.getByRole('button', { name: 'Thêm hóa đơn' }));
    await waitFor(() => expect(lastCall(/expenses$/, 'POST')).toBeTruthy());
    expect(lastCall(/expenses$/, 'POST')![1].json).toMatchObject({ splitType: 'SHARE', splits: [{ memberId: 'm-me', weight: 2 }, { memberId: 'm-b', weight: 1 }, { memberId: 'm-v', weight: 1 }] });
  });

  it('số tiền cụ thể: báo thiếu/vượt, CHẶN gửi khi lệch tổng, gửi được khi khớp', async () => {
    const u = userEvent.setup();
    wrap(<ExpenseFormDialog group={group()} onClose={() => undefined} />);
    await u.type(screen.getByPlaceholderText(/Ăn lẩu/), 'Thuê xe');
    await u.type(screen.getAllByRole('textbox')[1]!, '100');
    await u.click(screen.getByRole('radio', { name: 'Số tiền cụ thể' }));
    await u.click(screen.getByLabelText('Chia cho Nam')); // bỏ Nam
    const amounts = screen.getAllByLabelText('Số tiền');
    await u.type(amounts[0]!, '60');
    await u.type(amounts[1]!, '39');
    expect(screen.getByText(/Còn thiếu 1 ₫/)).toBeTruthy();

    await u.click(screen.getByRole('button', { name: 'Thêm hóa đơn' }));
    expect(screen.getByText('Tổng các phần phải đúng bằng tổng hóa đơn.')).toBeTruthy();
    expect(lastCall(/expenses$/, 'POST')).toBeUndefined(); // không gọi API

    await u.type(amounts[1]!, '1'); // 391 => vượt
    expect(screen.getByText(/Đang vượt/)).toBeTruthy();
    await u.clear(amounts[1]!);
    await u.type(amounts[1]!, '40');
    expect(screen.getByText(/Đã chia đủ/)).toBeTruthy();
    await u.click(screen.getByRole('button', { name: 'Thêm hóa đơn' }));
    await waitFor(() => expect(lastCall(/expenses$/, 'POST')).toBeTruthy());
    expect(lastCall(/expenses$/, 'POST')![1].json).toMatchObject({ splitType: 'EXACT', splits: [{ memberId: 'm-me', amount: 60 }, { memberId: 'm-b', amount: 40 }] });
  });

  it('thiếu tiêu đề/tổng: hiện lỗi và không gọi API', async () => {
    const u = userEvent.setup();
    wrap(<ExpenseFormDialog group={group()} onClose={() => undefined} />);
    await u.click(screen.getByRole('button', { name: 'Thêm hóa đơn' }));
    expect(screen.getByText('Nhập tiêu đề (tối đa 200 ký tự).')).toBeTruthy();
    expect(apiMock).not.toHaveBeenCalled();
  });

  it('upload ảnh hóa đơn: nén -> POST /receipts -> hiện ảnh -> gửi kèm receiptImageUrl', async () => {
    const u = userEvent.setup();
    const compressed = new File(['x'], 'proof.jpg', { type: 'image/jpeg' });
    compressMock.mockResolvedValue(compressed);
    const url = 'https://res.cloudinary.com/demo/image/upload/v1/smart-expense-splitter/receipts/3f2b8c1e-7a4d-4e5f-9b6a-1c2d3e4f5a6b.jpg';
    apiMock.mockImplementation(async (path: string) => (path.endsWith('/receipts') ? { url } : {}));

    const { container } = wrap(<ExpenseFormDialog group={group()} onClose={() => undefined} />);
    await u.type(screen.getByPlaceholderText(/Ăn lẩu/), 'Siêu thị');
    await u.type(screen.getAllByRole('textbox')[1]!, '90000');
    await u.upload(container.ownerDocument.querySelector('input[type=file]') as HTMLInputElement, new File(['raw'], 'bill.png', { type: 'image/png' }));

    await waitFor(() => expect(screen.getByAltText('Ảnh hóa đơn').getAttribute('src')).toBe(url));
    expect(compressMock).toHaveBeenCalledOnce();
    const upload = lastCall(/receipts$/, 'POST')!;
    expect((upload[1].form as FormData).get('file')).toBeInstanceOf(File);

    await u.click(screen.getByRole('button', { name: 'Thêm hóa đơn' }));
    await waitFor(() => expect(lastCall(/expenses$/, 'POST')).toBeTruthy());
    expect(lastCall(/expenses$/, 'POST')![1].json.receiptImageUrl).toBe(url);
  });

  it('sửa hóa đơn: gửi PUT kèm version', async () => {
    const u = userEvent.setup();
    wrap(
      <ExpenseFormDialog
        group={group()}
        expense={{
          id: 'e1', title: 'Tiền điện', totalAmount: 90, splitType: 'EQUAL', receiptImageUrl: null, version: 7, createdAt: '', updatedAt: '', createdByMe: true, locked: false,
          paidBy: { id: 'm-me', displayName: 'Tôi', isActive: true },
          splits: [{ memberId: 'm-me', displayName: 'Tôi', isActive: true, shareWeight: 1, owedAmount: 45 }, { memberId: 'm-b', displayName: 'Bình', isActive: true, shareWeight: 1, owedAmount: 45 }],
        }}
        onClose={() => undefined}
      />,
    );
    await u.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(lastCall(/expenses\/e1$/, 'PUT')).toBeTruthy());
    expect(lastCall(/expenses\/e1$/, 'PUT')![1].json).toMatchObject({ version: 7, title: 'Tiền điện', splitType: 'EQUAL', splits: [{ memberId: 'm-me' }, { memberId: 'm-b' }] });
  });

  it('server báo xung đột phiên bản (409): hiện thông báo cho người dùng', async () => {
    const u = userEvent.setup();
    apiMock.mockRejectedValue(new Error('Hóa đơn vừa được người khác thay đổi, hãy tải lại rồi thử lại'));
    wrap(<ExpenseFormDialog group={group()} onClose={() => undefined} />);
    await u.type(screen.getByPlaceholderText(/Ăn lẩu/), 'A');
    await u.type(screen.getAllByRole('textbox')[1]!, '10');
    await u.click(screen.getByRole('button', { name: 'Thêm hóa đơn' }));
    expect(await screen.findByText(/vừa được người khác thay đổi/)).toBeTruthy();
  });
});

describe('MembersTab — tương tác thật', () => {
  const claim = (over: Partial<Claim> = {}): Claim => ({ id: 'c1', status: 'PENDING', createdAt: '2026-12-01T00:00:00Z', target: { id: 'm-v', displayName: 'Nam' }, claimant: { fullName: 'Bình', email: 'binh@x.com', avatarUrl: null }, ...over });

  beforeEach(() => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  it('thêm thành viên ảo: POST kèm tên rồi xóa ô nhập', async () => {
    const u = userEvent.setup();
    wrap(<MembersTab group={group()} />, [[['claims', 'g1'], []]]);
    const input = screen.getByPlaceholderText(/Thêm người chưa có tài khoản/) as HTMLInputElement;
    await u.type(input, '  Hùng ');
    await u.click(screen.getByRole('button', { name: 'Thêm' }));
    await waitFor(() => expect(lastCall(/members\/virtual$/, 'POST')).toBeTruthy());
    expect(lastCall(/members\/virtual$/, 'POST')![1].json).toEqual({ displayName: 'Hùng' });
    await waitFor(() => expect(input.value).toBe(''));
  });

  it('thành viên gửi claim: "Đây là tôi" -> POST /claims với targetMemberId', async () => {
    const u = userEvent.setup();
    const g = group({ myRole: 'MEMBER', invite: null, members: [mem('m-me', 'Tôi', { isMe: true }), mem('m-v', 'Nam', { isVirtual: true })] });
    wrap(<MembersTab group={g} />, [[['claims', 'g1'], []]]);
    await u.click(screen.getByRole('button', { name: 'Đây là tôi' }));
    await waitFor(() => expect(lastCall(/claims$/, 'POST')).toBeTruthy());
    expect(lastCall(/claims$/, 'POST')![1].json).toEqual({ targetMemberId: 'm-v' });
  });

  it('không xác nhận hộp thoại thì KHÔNG gửi claim', async () => {
    const u = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const g = group({ myRole: 'MEMBER', invite: null, members: [mem('m-me', 'Tôi', { isMe: true }), mem('m-v', 'Nam', { isVirtual: true })] });
    wrap(<MembersTab group={g} />, [[['claims', 'g1'], []]]);
    await u.click(screen.getByRole('button', { name: 'Đây là tôi' }));
    expect(apiMock).not.toHaveBeenCalled();
  });

  it('Admin duyệt / từ chối claim: POST đúng endpoint', async () => {
    const u = userEvent.setup();
    wrap(<MembersTab group={group()} />, [[['claims', 'g1'], [claim(), claim({ id: 'c2', claimant: { fullName: 'Chi', email: 'chi@x.com', avatarUrl: null } })]]]);
    const list = screen.getByText('Yêu cầu chờ bạn duyệt').closest('div')!;
    const approve = within(list).getAllByRole('button', { name: 'Duyệt' })[0]!;
    await u.click(approve);
    await waitFor(() => expect(lastCall(/claims\/c1\/approve$/, 'POST')).toBeTruthy());
    await u.click(within(list).getAllByRole('button', { name: 'Từ chối' })[1]!);
    await waitFor(() => expect(lastCall(/claims\/c2\/reject$/, 'POST')).toBeTruthy());
  });

  it('Admin: tạo link mời mới và lưu trữ nhóm gọi đúng endpoint', async () => {
    const u = userEvent.setup();
    wrap(<MembersTab group={group()} />, [[['claims', 'g1'], []]]);
    await u.click(screen.getByRole('button', { name: 'Tạo link mới' }));
    await waitFor(() => expect(lastCall(/invite\/regenerate$/, 'POST')).toBeTruthy());
    await u.click(screen.getByRole('button', { name: 'Lưu trữ nhóm' }));
    await waitFor(() => expect(lastCall(/g1\/archive$/, 'POST')).toBeTruthy());
  });

  it('Admin ẩn một thành viên: DELETE /members/:id', async () => {
    const u = userEvent.setup();
    wrap(<MembersTab group={group()} />, [[['claims', 'g1'], []]]);
    const row = screen.getByText('Bình').closest('li')!;
    await u.click(within(row).getByRole('button', { name: 'Ẩn' }));
    await waitFor(() => expect(lastCall(/members\/m-b$/, 'DELETE')).toBeTruthy());
  });

  it('lỗi từ server được hiển thị', async () => {
    const u = userEvent.setup();
    apiMock.mockRejectedValue(new Error('Hồ sơ hiện tại của bạn đã có giao dịch, MVP chưa hỗ trợ gộp hồ sơ'));
    const g = group({ myRole: 'MEMBER', invite: null, members: [mem('m-me', 'Tôi', { isMe: true }), mem('m-v', 'Nam', { isVirtual: true })] });
    wrap(<MembersTab group={g} />, [[['claims', 'g1'], []]]);
    await u.click(screen.getByRole('button', { name: 'Đây là tôi' }));
    expect(await screen.findByText(/chưa hỗ trợ gộp hồ sơ/)).toBeTruthy();
  });
});

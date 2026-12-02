// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { apiMock, compressMock } = vi.hoisted(() => ({ apiMock: vi.fn(), compressMock: vi.fn() }));
vi.mock('../lib/api', () => ({ api: apiMock, ApiError: class extends Error {}, refreshSession: vi.fn(), clearSession: vi.fn(), warmUpApi: vi.fn() }));
vi.mock('../lib/compressImage', () => ({ compressImage: compressMock }));

import type { CreateSettlementResult, Settlement } from '../lib/types';
import { PayDialog } from './PayDialog';

const party = (memberId: string, isMe = false) => ({ memberId, displayName: memberId, isVirtual: false, isMe });
const settlement = (over: Partial<Settlement> = {}): Settlement => ({
  id: 's1', status: 'AWAITING_PROOF', method: 'QR', amount: 120000, referenceCode: 'SES8F3A21', proofImageUrl: null, statusReason: null,
  createdAt: '2026-12-01T00:00:00Z', submittedAt: null, confirmedAt: null, overdue: false, payer: party('me', true), receiver: party('a'), actions: ['SUBMIT_PROOF', 'CANCEL'],
  payment: { qrImageUrl: 'https://img.vietqr.io/image/VCB-0123456789-compact2.png?amount=120000&addInfo=SES8F3A21', bankCode: 'VCB', accountNumber: '0123456789', accountName: 'NGUYEN VAN A', transferContent: 'SES8F3A21' },
  ...over,
});
const target = { receiverMemberId: 'a', receiverName: 'An', canReceiveQr: true, amount: 120000 };

function show(props: Partial<React.ComponentProps<typeof PayDialog>> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <PayDialog groupId="g1" myMemberId="me" target={target} inFlightCount={0} onClose={() => undefined} {...props} />
    </QueryClientProvider>,
  );
}
const lastCall = (path: RegExp, method: string) => apiMock.mock.calls.filter((c) => path.test(c[0]) && c[1]?.method === method).at(-1);

beforeEach(() => {
  apiMock.mockReset();
  apiMock.mockResolvedValue({});
  compressMock.mockReset();
});
afterEach(cleanup);

describe('PayDialog — luồng thanh toán', () => {
  it('QR: tạo bản nháp -> hiện mã VietQR + thông tin chuyển khoản -> tải chứng từ (nén, upload, nộp) -> hoàn tất', async () => {
    const u = userEvent.setup();
    const proof = new File(['x'], 'proof.jpg', { type: 'image/jpeg' });
    compressMock.mockResolvedValue(proof);
    const url = 'https://res.cloudinary.com/demo/image/upload/v1/smart-expense-splitter/receipts/3f2b8c1e-7a4d-4e5f-9b6a-1c2d3e4f5a6b.jpg';
    apiMock.mockImplementation(async (path: string) => {
      if (path.endsWith('/settlements')) return { settlement: settlement(), reusedDraft: false, duplicateWarning: null } satisfies CreateSettlementResult;
      if (path.endsWith('/receipts')) return { url };
      return {};
    });

    const { container } = show();
    await u.click(screen.getByRole('button', { name: 'Tiếp tục' }));
    await waitFor(() => expect(lastCall(/settlements$/, 'POST')).toBeTruthy());
    expect(lastCall(/settlements$/, 'POST')![1].json).toEqual({ payerMemberId: 'me', receiverMemberId: 'a', amount: 120000, method: 'QR' });

    // bước QR
    const qr = await screen.findByAltText(/Mã VietQR/);
    expect(qr.getAttribute('src')).toContain('img.vietqr.io/image/VCB-0123456789');
    expect(screen.getByText('SES8F3A21')).toBeTruthy();
    expect(screen.getByText('0123456789')).toBeTruthy();

    await u.upload(container.ownerDocument.querySelector('input[type=file]') as HTMLInputElement, new File(['raw'], 'bill.png', { type: 'image/png' }));
    await waitFor(() => expect(lastCall(/settlements\/s1\/submit$/, 'POST')).toBeTruthy());
    expect(compressMock).toHaveBeenCalledOnce();
    expect((lastCall(/receipts$/, 'POST')![1].form as FormData).get('file')).toBe(proof);
    expect(lastCall(/submit$/, 'POST')![1].json).toEqual({ proofImageUrl: url });
    expect(await screen.findByText(/sẽ xác nhận khi nhận được tiền/)).toBeTruthy();
  });

  it('tiền mặt: gửi method CASH rồi báo đã gửi, không hiện QR', async () => {
    const u = userEvent.setup();
    apiMock.mockResolvedValue({ settlement: settlement({ method: 'CASH', status: 'PENDING', payment: null }), reusedDraft: false, duplicateWarning: null });
    show();
    await u.click(screen.getByLabelText(/Tiền mặt/));
    await u.click(screen.getByRole('button', { name: 'Tiếp tục' }));
    await waitFor(() => expect(lastCall(/settlements$/, 'POST')).toBeTruthy());
    expect(lastCall(/settlements$/, 'POST')![1].json.method).toBe('CASH');
    expect(await screen.findByText(/Đã gửi!/)).toBeTruthy();
    expect(screen.queryByAltText(/Mã VietQR/)).toBeNull();
  });

  it('người nhận không có QR (ảo / chưa điền ngân hàng): chỉ chọn được tiền mặt', async () => {
    show({ target: { ...target, canReceiveQr: false } });
    const qrRadio = screen.getByLabelText(/Chuyển khoản VietQR/) as HTMLInputElement;
    expect(qrRadio.disabled).toBe(true);
    expect((screen.getByLabelText(/Tiền mặt/) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(/thành viên ảo hoặc chưa cập nhật tài khoản ngân hàng/)).toBeTruthy();
  });

  it('cảnh báo trả trùng (không chặn): vẫn bấm Tiếp tục được', async () => {
    const u = userEvent.setup();
    show({ inFlightCount: 2 });
    expect(screen.getByText(/đang có 2 khoản trả cho người này chưa được xác nhận/)).toBeTruthy();
    apiMock.mockResolvedValue({ settlement: settlement(), reusedDraft: false, duplicateWarning: { inFlightCount: 2 } });
    await u.click(screen.getByRole('button', { name: 'Tiếp tục' }));
    await waitFor(() => expect(lastCall(/settlements$/, 'POST')).toBeTruthy());
  });

  it('tái sử dụng bản nháp cũ: báo rõ và vẫn giữ mã chuyển khoản', async () => {
    const u = userEvent.setup();
    apiMock.mockResolvedValue({ settlement: settlement(), reusedDraft: true, duplicateWarning: null });
    show();
    await u.click(screen.getByRole('button', { name: 'Tiếp tục' }));
    expect(await screen.findByText(/dùng lại bản nháp/)).toBeTruthy();
    expect(screen.getByText('SES8F3A21')).toBeTruthy();
  });

  it('số tiền không hợp lệ: nút Tiếp tục bị khóa', async () => {
    const u = userEvent.setup();
    show();
    const amount = screen.getByRole('textbox');
    await u.clear(amount);
    expect((screen.getByRole('button', { name: 'Tiếp tục' }) as HTMLButtonElement).disabled).toBe(true);
    await u.type(amount, '10000000001');
    expect((screen.getByRole('button', { name: 'Tiếp tục' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('tiếp tục bản nháp (draft): đi thẳng vào bước QR, không gọi tạo mới', async () => {
    show({ draft: settlement() });
    expect(await screen.findByAltText(/Mã VietQR/)).toBeTruthy();
    expect(apiMock).not.toHaveBeenCalled();
  });

  it('upload chứng từ thất bại: hiện lỗi và không chuyển sang hoàn tất', async () => {
    const u = userEvent.setup();
    compressMock.mockRejectedValue(new Error('Không nén được ảnh'));
    const { container } = show({ draft: settlement() });
    await u.upload(container.ownerDocument.querySelector('input[type=file]') as HTMLInputElement, new File(['raw'], 'bill.png', { type: 'image/png' }));
    expect(await screen.findByText('Không nén được ảnh')).toBeTruthy();
    expect(screen.queryByText(/Đã gửi!/)).toBeNull();
  });
});

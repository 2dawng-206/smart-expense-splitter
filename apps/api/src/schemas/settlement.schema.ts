import { z } from 'zod';
import { MAX_AMOUNT_VND } from '../lib/money';
import { isOwnReceiptUrl } from '../lib/receiptUrl';
import { isValidAccountNumber, isValidBankCode } from '../lib/vietqr';

const id = z.string().uuid();

export const settlementParams = z.object({ groupId: id, settlementId: id });
export const settlementListQuery = z.object({ scope: z.enum(['active', 'history']).default('active') });

export const createSettlementBody = z.object({
  payerMemberId: id,
  receiverMemberId: id,
  amount: z.number().int().min(1).max(MAX_AMOUNT_VND),
  method: z.enum(['QR', 'CASH']),
});

export const submitProofBody = z.object({
  proofImageUrl: z.string().max(500).refine(isOwnReceiptUrl, 'URL ảnh không phải ảnh đã tải lên hệ thống'),
});

/** DISPUTED và REJECTED bắt buộc có lý do. */
export const reasonBody = z.object({ reason: z.string().trim().min(3, 'Vui lòng nhập lý do').max(500) });

export const bankBody = z.object({
  bankCode: z.string().trim().refine(isValidBankCode, 'Mã ngân hàng không hợp lệ (vd: VCB, MB, TPB)').transform((v) => v.toUpperCase()),
  bankAccountNumber: z.string().trim().refine(isValidAccountNumber, 'Số tài khoản gồm 6–19 chữ số'),
});

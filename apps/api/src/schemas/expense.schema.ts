import { z } from 'zod';
import { MAX_AMOUNT_VND } from '../lib/money';
import { isOwnReceiptUrl } from '../lib/receiptUrl';

const id = z.string().uuid();
const amount = z.number().int().min(1).max(MAX_AMOUNT_VND); // 1 .. 10 tỷ VND
const MAX_SPLITS = 200;

const common = {
  title: z.string().trim().min(1).max(200),
  totalAmount: amount,
  paidByMemberId: id,
  receiptImageUrl: z.string().max(500).refine(isOwnReceiptUrl, 'URL ảnh không phải ảnh đã tải lên hệ thống').nullable().optional(),
};

const equal = z.object({
  ...common,
  splitType: z.literal('EQUAL'),
  splits: z.array(z.object({ memberId: id })).min(1).max(MAX_SPLITS),
});

const share = z.object({
  ...common,
  splitType: z.literal('SHARE'),
  splits: z.array(z.object({ memberId: id, weight: z.number().int().min(1).max(1_000) })).min(1).max(MAX_SPLITS),
});

const exact = z.object({
  ...common,
  splitType: z.literal('EXACT'),
  splits: z.array(z.object({ memberId: id, amount: z.number().int().min(0).max(MAX_AMOUNT_VND) })).min(1).max(MAX_SPLITS),
});

/** Payload tạo/sửa hóa đơn: 3 kiểu chia, splits không rỗng, không trùng memberId. */
export const expenseInputSchema = z.discriminatedUnion('splitType', [equal, share, exact]).refine(
  (v) => new Set(v.splits.map((s) => s.memberId)).size === v.splits.length,
  { message: 'memberId bị trùng trong splits', path: ['splits'] },
);
export type ExpenseInput = z.infer<typeof expenseInputSchema>;

export const expenseParams = z.object({ groupId: id, expenseId: id });
export const versionBody = z.object({ version: z.number().int().min(1) });
export const versionQuery = z.object({ version: z.coerce.number().int().min(1) });
export const expenseListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: id.optional(),
});

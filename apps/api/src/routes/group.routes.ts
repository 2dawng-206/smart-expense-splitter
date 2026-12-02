import { Router } from 'express';
import { approveClaim, createClaim, listClaims, rejectClaim } from '../controllers/claim.controller';
import {
  archiveGroup,
  createGroup,
  getGroup,
  joinGroup,
  listGroups,
  regenerateInvite,
  renameGroup,
  reopenGroup,
} from '../controllers/group.controller';
import {
  cancelSettlement,
  confirmSettlement,
  createSettlement,
  disputeSettlement,
  listSettlements,
  rejectSettlement,
  submitProof,
} from '../controllers/settlement.controller';
import { getBalances } from '../controllers/ledger.controller';
import { createExpense, deleteExpense, getExpense, listExpenses, updateExpense } from '../controllers/expense.controller';
import { uploadReceipt } from '../controllers/upload.controller';
import { requireGroupMember } from '../middlewares/groupMember';
import { uploadLimiter } from '../middlewares/rateLimit';
import { receiptUpload } from '../middlewares/upload';
import { addVirtualMember, listMembers, removeMember } from '../controllers/member.controller';

export const groupRouter = Router();

// Nhóm
groupRouter.get('/', listGroups);
groupRouter.post('/', createGroup);
groupRouter.post('/join', joinGroup);
groupRouter.get('/:groupId', getGroup);
groupRouter.patch('/:groupId', renameGroup);
groupRouter.post('/:groupId/archive', archiveGroup);
groupRouter.post('/:groupId/reopen', reopenGroup);
groupRouter.post('/:groupId/invite/regenerate', regenerateInvite);

// Thành viên
groupRouter.get('/:groupId/members', listMembers);
groupRouter.post('/:groupId/members/virtual', addVirtualMember);
groupRouter.delete('/:groupId/members/:memberId', removeMember);

// Claim hồ sơ thành viên ảo
groupRouter.get('/:groupId/claims', listClaims);
groupRouter.post('/:groupId/claims', createClaim);
groupRouter.post('/:groupId/claims/:claimId/approve', approveClaim);
groupRouter.post('/:groupId/claims/:claimId/reject', rejectClaim);

// Hóa đơn (optimistic locking bằng `version`)
groupRouter.get('/:groupId/expenses', listExpenses);
groupRouter.post('/:groupId/expenses', createExpense);
groupRouter.get('/:groupId/expenses/:expenseId', getExpense);
groupRouter.put('/:groupId/expenses/:expenseId', updateExpense);
groupRouter.delete('/:groupId/expenses/:expenseId', deleteExpense); // ?version=N

// Upload ảnh hóa đơn: kiểm tra thành viên -> rate limit -> multer 3 MB -> magic bytes -> Cloudinary
groupRouter.post('/:groupId/receipts', requireGroupMember, uploadLimiter, receiptUpload, uploadReceipt);

// Sổ cái: số dư (net / effective_net) + gợi ý chuyển tiền tối ưu, luôn tính khi đọc
groupRouter.get('/:groupId/balances', getBalances);

// Thanh toán (state machine 6 trạng thái). Ảnh chứng từ tải lên qua POST /:groupId/receipts rồi gửi URL vào /submit
groupRouter.get('/:groupId/settlements', listSettlements);
groupRouter.post('/:groupId/settlements', createSettlement);
groupRouter.post('/:groupId/settlements/:settlementId/submit', submitProof);
groupRouter.post('/:groupId/settlements/:settlementId/cancel', cancelSettlement);
groupRouter.post('/:groupId/settlements/:settlementId/confirm', confirmSettlement);
groupRouter.post('/:groupId/settlements/:settlementId/dispute', disputeSettlement);
groupRouter.post('/:groupId/settlements/:settlementId/reject', rejectSettlement);

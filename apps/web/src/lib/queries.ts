import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import type { Balances, CreateSettlementResult, GroupSummary, Settlement, SettlementAction, User } from './types';

// TanStack Query tự refetch khi focus lại cửa sổ (không dùng WebSocket)
export const useGroups = () =>
  useQuery({ queryKey: ['groups'], queryFn: () => api<{ groups: GroupSummary[] }>('/api/groups').then((r) => r.groups) });

export const useBalances = (groupId: string) =>
  useQuery({ queryKey: ['balances', groupId], queryFn: () => api<Balances>(`/api/groups/${groupId}/balances`) });

export const useSettlements = (groupId: string) =>
  useQuery({
    queryKey: ['settlements', groupId],
    queryFn: () => api<{ settlements: Settlement[] }>(`/api/groups/${groupId}/settlements`).then((r) => r.settlements),
  });

/** Sau mọi thay đổi thanh toán: làm mới cả số dư lẫn danh sách giao dịch. */
function useRefreshSettleData(groupId: string) {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: ['balances', groupId] }), qc.invalidateQueries({ queryKey: ['settlements', groupId] })]);
}

export function useCreateSettlement(groupId: string) {
  const refresh = useRefreshSettleData(groupId);
  return useMutation({
    mutationFn: (body: { payerMemberId: string; receiverMemberId: string; amount: number; method: 'QR' | 'CASH' }) =>
      api<CreateSettlementResult>(`/api/groups/${groupId}/settlements`, { method: 'POST', json: body }),
    onSuccess: refresh,
  });
}

const ACTION_PATH: Record<Exclude<SettlementAction, 'SUBMIT_PROOF'>, string> = {
  CANCEL: 'cancel',
  CONFIRM: 'confirm',
  DISPUTE: 'dispute',
  REJECT: 'reject',
};

export function useSettlementAction(groupId: string) {
  const refresh = useRefreshSettleData(groupId);
  return useMutation({
    mutationFn: (p: { id: string; action: Exclude<SettlementAction, 'SUBMIT_PROOF'>; reason?: string }) =>
      api(`/api/groups/${groupId}/settlements/${p.id}/${ACTION_PATH[p.action]}`, {
        method: 'POST',
        json: p.reason ? { reason: p.reason } : {},
      }),
    onSuccess: refresh,
  });
}

/** Tải ảnh chứng từ (đã nén) lên Cloudinary rồi nộp URL để chuyển AWAITING_PROOF -> PENDING. */
export function useSubmitProof(groupId: string) {
  const refresh = useRefreshSettleData(groupId);
  return useMutation({
    mutationFn: async (p: { id: string; file: File }) => {
      const form = new FormData();
      form.append('file', p.file);
      const { url } = await api<{ url: string }>(`/api/groups/${groupId}/receipts`, { method: 'POST', form });
      return api(`/api/groups/${groupId}/settlements/${p.id}/submit`, { method: 'POST', json: { proofImageUrl: url } });
    },
    onSuccess: refresh,
  });
}

export function useUpdateBank(onSaved: (user: User) => void) {
  return useMutation({
    mutationFn: (body: { bankCode: string; bankAccountNumber: string }) =>
      api<{ user: User }>('/api/users/me/bank', { method: 'PUT', json: body }).then((r) => r.user),
    onSuccess: onSaved,
  });
}

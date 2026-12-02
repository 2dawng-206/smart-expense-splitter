import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { compressImage } from './compressImage';
import type { ExpensePayload } from './expenseForm';
import type { Balances, Claim, CreateSettlementResult, ExpensePage, GroupDetail, GroupSummary, Member, Settlement, SettlementAction, User } from './types';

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

// ---------------------------------------------------------------------------------------------
// Nhóm, thành viên, claim
// ---------------------------------------------------------------------------------------------
export const useGroup = (groupId: string) =>
  useQuery({ queryKey: ['group', groupId], queryFn: () => api<{ group: GroupDetail }>(`/api/groups/${groupId}`).then((r) => r.group) });

export const useClaims = (groupId: string) =>
  useQuery({ queryKey: ['claims', groupId], queryFn: () => api<{ claims: Claim[] }>(`/api/groups/${groupId}/claims`).then((r) => r.claims) });

/** Mọi thay đổi về nhóm/thành viên/claim đều có thể ảnh hưởng hóa đơn, số dư và tất toán: làm mới hết. */
function useRefreshGroupData(groupId: string) {
  const qc = useQueryClient();
  return () =>
    Promise.all(['group', 'claims', 'expenses', 'balances', 'settlements'].map((k) => qc.invalidateQueries({ queryKey: [k, groupId] })));
}

export function useCreateGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api<{ group: GroupDetail }>('/api/groups', { method: 'POST', json: { name } }).then((r) => r.group),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['groups'] }),
  });
}

export function useJoinGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => api<{ group: GroupDetail }>('/api/groups/join', { method: 'POST', json: { code } }).then((r) => r.group),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['groups'] }),
  });
}

export function useGroupAdminActions(groupId: string) {
  const refresh = useRefreshGroupData(groupId);
  const qc = useQueryClient();
  const post = (path: string) => api(`/api/groups/${groupId}/${path}`, { method: 'POST' });
  return {
    regenerateInvite: useMutation({ mutationFn: () => post('invite/regenerate'), onSuccess: refresh }),
    archive: useMutation({ mutationFn: () => post('archive'), onSuccess: () => Promise.all([refresh(), qc.invalidateQueries({ queryKey: ['groups'] })]) }),
    reopen: useMutation({ mutationFn: () => post('reopen'), onSuccess: () => Promise.all([refresh(), qc.invalidateQueries({ queryKey: ['groups'] })]) }),
  };
}

export function useMemberActions(groupId: string) {
  const refresh = useRefreshGroupData(groupId);
  const qc = useQueryClient();
  return {
    addVirtual: useMutation({
      mutationFn: (displayName: string) => api<{ member: Member }>(`/api/groups/${groupId}/members/virtual`, { method: 'POST', json: { displayName } }),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (memberId: string) => api(`/api/groups/${groupId}/members/${memberId}`, { method: 'DELETE' }),
      onSuccess: () => Promise.all([refresh(), qc.invalidateQueries({ queryKey: ['groups'] })]),
    }),
    createClaim: useMutation({
      mutationFn: (targetMemberId: string) => api(`/api/groups/${groupId}/claims`, { method: 'POST', json: { targetMemberId } }),
      onSuccess: refresh,
    }),
    reviewClaim: useMutation({
      mutationFn: (p: { claimId: string; decision: 'approve' | 'reject' }) => api(`/api/groups/${groupId}/claims/${p.claimId}/${p.decision}`, { method: 'POST' }),
      onSuccess: refresh,
    }),
  };
}

// ---------------------------------------------------------------------------------------------
// Hóa đơn
// ---------------------------------------------------------------------------------------------
export const useExpenses = (groupId: string) =>
  useInfiniteQuery({
    queryKey: ['expenses', groupId],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api<ExpensePage>(`/api/groups/${groupId}/expenses?limit=20${pageParam ? `&cursor=${pageParam}` : ''}`),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

export function useSaveExpense(groupId: string) {
  const qc = useQueryClient();
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['expenses', groupId] }), qc.invalidateQueries({ queryKey: ['balances', groupId] })]);
  return useMutation({
    mutationFn: (p: { payload: ExpensePayload; edit?: { id: string; version: number } }) =>
      p.edit
        ? api(`/api/groups/${groupId}/expenses/${p.edit.id}`, { method: 'PUT', json: { ...p.payload, version: p.edit.version } })
        : api(`/api/groups/${groupId}/expenses`, { method: 'POST', json: p.payload }),
    onSuccess: refresh,
    onError: refresh, // gặp 409 (người khác vừa sửa) thì tải lại danh sách để thấy bản mới nhất
  });
}

export function useDeleteExpense(groupId: string) {
  const qc = useQueryClient();
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['expenses', groupId] }), qc.invalidateQueries({ queryKey: ['balances', groupId] })]);
  return useMutation({
    mutationFn: (p: { id: string; version: number }) => api(`/api/groups/${groupId}/expenses/${p.id}?version=${p.version}`, { method: 'DELETE' }),
    onSuccess: refresh,
    onError: refresh,
  });
}

/** Nén ảnh ở trình duyệt (<= 500 KB) rồi tải lên; trả về URL để gắn vào hóa đơn. */
export function useUploadReceipt(groupId: string) {
  return useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('file', await compressImage(file));
      return api<{ url: string }>(`/api/groups/${groupId}/receipts`, { method: 'POST', form }).then((r) => r.url);
    },
  });
}

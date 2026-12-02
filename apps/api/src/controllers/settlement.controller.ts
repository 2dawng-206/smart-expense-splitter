import type { Request, Response } from 'express';
import { groupParams } from '../schemas/group.schema';
import { createSettlementBody, reasonBody, settlementListQuery, settlementParams, submitProofBody } from '../schemas/settlement.schema';
import { settlementService } from '../services/settlement.service';

const uid = (req: Request) => req.auth!.userId;

export async function listSettlements(req: Request, res: Response): Promise<void> {
  const { groupId } = groupParams.parse(req.params);
  const { scope } = settlementListQuery.parse(req.query);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ settlements: await settlementService.list(groupId, uid(req), scope) });
}

/** 201 khi tạo mới, 200 khi tái sử dụng bản nháp QR cũ. */
export async function createSettlement(req: Request, res: Response): Promise<void> {
  const { groupId } = groupParams.parse(req.params);
  const input = createSettlementBody.parse(req.body);
  const result = await settlementService.create(groupId, uid(req), input);
  res.status(result.reusedDraft ? 200 : 201).json(result);
}

export async function submitProof(req: Request, res: Response): Promise<void> {
  const { groupId, settlementId } = settlementParams.parse(req.params);
  const { proofImageUrl } = submitProofBody.parse(req.body);
  res.json({ settlement: await settlementService.submitProof(groupId, uid(req), settlementId, proofImageUrl) });
}

export async function cancelSettlement(req: Request, res: Response): Promise<void> {
  const { groupId, settlementId } = settlementParams.parse(req.params);
  res.json({ settlement: await settlementService.cancel(groupId, uid(req), settlementId) });
}

export async function confirmSettlement(req: Request, res: Response): Promise<void> {
  const { groupId, settlementId } = settlementParams.parse(req.params);
  res.json({ settlement: await settlementService.confirm(groupId, uid(req), settlementId) });
}

export async function disputeSettlement(req: Request, res: Response): Promise<void> {
  const { groupId, settlementId } = settlementParams.parse(req.params);
  const { reason } = reasonBody.parse(req.body);
  res.json({ settlement: await settlementService.dispute(groupId, uid(req), settlementId, reason) });
}

export async function rejectSettlement(req: Request, res: Response): Promise<void> {
  const { groupId, settlementId } = settlementParams.parse(req.params);
  const { reason } = reasonBody.parse(req.body);
  res.json({ settlement: await settlementService.reject(groupId, uid(req), settlementId, reason) });
}

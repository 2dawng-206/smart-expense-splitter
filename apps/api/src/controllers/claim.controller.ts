import type { Request, Response } from 'express';
import { claimListQuery, claimParams, createClaimBody, groupParams } from '../schemas/group.schema';
import { claimService } from '../services/claim.service';

const uid = (req: Request) => req.auth!.userId;

export async function createClaim(req: Request, res: Response): Promise<void> {
  const { groupId } = groupParams.parse(req.params);
  const { targetMemberId } = createClaimBody.parse(req.body);
  res.status(201).json({ claim: await claimService.createClaim(groupId, uid(req), targetMemberId) });
}

export async function listClaims(req: Request, res: Response): Promise<void> {
  const { groupId } = groupParams.parse(req.params);
  const { status } = claimListQuery.parse(req.query);
  res.json({ claims: await claimService.listClaims(groupId, uid(req), status) });
}

export async function approveClaim(req: Request, res: Response): Promise<void> {
  const { groupId, claimId } = claimParams.parse(req.params);
  res.json({ member: await claimService.approveClaim(groupId, uid(req), claimId) });
}

export async function rejectClaim(req: Request, res: Response): Promise<void> {
  const { groupId, claimId } = claimParams.parse(req.params);
  await claimService.rejectClaim(groupId, uid(req), claimId);
  res.status(204).end();
}

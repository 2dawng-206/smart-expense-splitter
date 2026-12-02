import type { Request, Response } from 'express';
import { groupParams, memberParams, virtualMemberBody } from '../schemas/group.schema';
import { memberService } from '../services/member.service';

const uid = (req: Request) => req.auth!.userId;

export async function listMembers(req: Request, res: Response): Promise<void> {
  const { groupId } = groupParams.parse(req.params);
  res.json({ members: await memberService.listMembers(groupId, uid(req)) });
}

export async function addVirtualMember(req: Request, res: Response): Promise<void> {
  const { groupId } = groupParams.parse(req.params);
  const { displayName } = virtualMemberBody.parse(req.body);
  res.status(201).json({ member: await memberService.addVirtualMember(groupId, uid(req), displayName) });
}

export async function removeMember(req: Request, res: Response): Promise<void> {
  const { groupId, memberId } = memberParams.parse(req.params);
  await memberService.removeMember(groupId, uid(req), memberId);
  res.status(204).end();
}

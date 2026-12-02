import type { Request, Response } from 'express';
import {
  createGroupBody,
  groupListQuery,
  groupParams,
  joinGroupBody,
  updateGroupBody,
} from '../schemas/group.schema';
import { groupService } from '../services/group.service';

// requireAuth đã chạy trước các handler này nên req.auth luôn có giá trị
const uid = (req: Request) => req.auth!.userId;

export async function listGroups(req: Request, res: Response): Promise<void> {
  const { status } = groupListQuery.parse(req.query);
  res.json({ groups: await groupService.listMyGroups(uid(req), status) });
}

export async function createGroup(req: Request, res: Response): Promise<void> {
  const { name } = createGroupBody.parse(req.body);
  res.status(201).json({ group: await groupService.createGroup(uid(req), name) });
}

export async function joinGroup(req: Request, res: Response): Promise<void> {
  const { code } = joinGroupBody.parse(req.body);
  res.json({ group: await groupService.joinByCode(uid(req), code) });
}

export async function getGroup(req: Request, res: Response): Promise<void> {
  const { groupId } = groupParams.parse(req.params);
  res.json({ group: await groupService.getGroup(groupId, uid(req)) });
}

export async function renameGroup(req: Request, res: Response): Promise<void> {
  const { groupId } = groupParams.parse(req.params);
  const { name } = updateGroupBody.parse(req.body);
  res.json({ group: await groupService.renameGroup(groupId, uid(req), name) });
}

export async function archiveGroup(req: Request, res: Response): Promise<void> {
  const { groupId } = groupParams.parse(req.params);
  res.json({ group: await groupService.archiveGroup(groupId, uid(req)) });
}

export async function reopenGroup(req: Request, res: Response): Promise<void> {
  const { groupId } = groupParams.parse(req.params);
  res.json({ group: await groupService.reopenGroup(groupId, uid(req)) });
}

export async function regenerateInvite(req: Request, res: Response): Promise<void> {
  const { groupId } = groupParams.parse(req.params);
  res.json({ invite: await groupService.regenerateInvite(groupId, uid(req)) });
}

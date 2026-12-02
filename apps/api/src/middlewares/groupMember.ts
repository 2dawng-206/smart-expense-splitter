import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { groupParams } from '../schemas/group.schema';
import { requireMember } from '../services/access';

/** Chặn người ngoài nhóm TRƯỚC khi nhận body nặng (vd upload ảnh). Không phải thành viên => 404. */
export async function requireGroupMember(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const { groupId } = groupParams.parse(req.params);
  await requireMember(prisma, groupId, req.auth!.userId);
  next();
}

import type { Request, Response } from 'express';
import { groupParams } from '../schemas/group.schema';
import { ledgerService } from '../services/ledger.service';

/** GET /api/groups/:groupId/balances */
export async function getBalances(req: Request, res: Response): Promise<void> {
  const { groupId } = groupParams.parse(req.params);
  res.setHeader('Cache-Control', 'no-store');
  res.json(await ledgerService.getBalances(groupId, req.auth!.userId));
}

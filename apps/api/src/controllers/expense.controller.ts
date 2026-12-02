import type { Request, Response } from 'express';
import { expenseInputSchema, expenseListQuery, expenseParams, versionBody, versionQuery } from '../schemas/expense.schema';
import { groupParams } from '../schemas/group.schema';
import { expenseService } from '../services/expense.service';

const uid = (req: Request) => req.auth!.userId;

export async function createExpense(req: Request, res: Response): Promise<void> {
  const { groupId } = groupParams.parse(req.params);
  const input = expenseInputSchema.parse(req.body);
  res.status(201).json({ expense: await expenseService.create(groupId, uid(req), input) });
}

export async function listExpenses(req: Request, res: Response): Promise<void> {
  const { groupId } = groupParams.parse(req.params);
  res.json(await expenseService.list(groupId, uid(req), expenseListQuery.parse(req.query)));
}

export async function getExpense(req: Request, res: Response): Promise<void> {
  const { groupId, expenseId } = expenseParams.parse(req.params);
  res.json({ expense: await expenseService.get(groupId, uid(req), expenseId) });
}

export async function updateExpense(req: Request, res: Response): Promise<void> {
  const { groupId, expenseId } = expenseParams.parse(req.params);
  const { version } = versionBody.parse(req.body); // version client đã đọc
  const input = expenseInputSchema.parse(req.body); // zod bỏ qua field `version` thừa
  res.json({ expense: await expenseService.update(groupId, uid(req), expenseId, version, input) });
}

export async function deleteExpense(req: Request, res: Response): Promise<void> {
  const { groupId, expenseId } = expenseParams.parse(req.params);
  const { version } = versionQuery.parse(req.query);
  await expenseService.remove(groupId, uid(req), expenseId, version);
  res.status(204).end();
}

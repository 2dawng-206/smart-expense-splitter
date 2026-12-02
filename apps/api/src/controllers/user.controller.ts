import type { Request, Response } from 'express';
import { userRepository } from '../repositories/user.repository';
import { bankBody } from '../schemas/settlement.schema';

/** PUT /api/users/me/bank — thông tin nhận tiền để người khác tạo VietQR trả cho mình. */
export async function updateMyBank(req: Request, res: Response): Promise<void> {
  const data = bankBody.parse(req.body);
  res.json({ user: await userRepository.updateBank(req.auth!.userId, data) });
}

import { Router } from 'express';
import { updateMyBank } from '../controllers/user.controller';

export const userRouter = Router();
userRouter.put('/me/bank', updateMyBank);

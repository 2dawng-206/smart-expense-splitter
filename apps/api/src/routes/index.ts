import { Router } from 'express';
import { requireAuth } from '../middlewares/auth';
import { authLimiter } from '../middlewares/rateLimit';
import { authRouter } from './auth.routes';
import { groupRouter } from './group.routes';
import { healthRouter } from './health.routes';
import { userRouter } from './user.routes';

export const apiRouter = Router();

apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authLimiter, authRouter);
apiRouter.use('/groups', requireAuth, groupRouter); // mọi route nhóm đều cần đăng nhập
apiRouter.use('/users', requireAuth, userRouter);

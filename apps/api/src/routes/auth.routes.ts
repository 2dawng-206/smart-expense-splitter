import { Router } from 'express';
import { googleCallback, googleLogin, logout, me, refresh } from '../controllers/auth.controller';
import { requireAuth } from '../middlewares/auth';

export const authRouter = Router();

authRouter.get('/google', googleLogin);
authRouter.get('/google/callback', googleCallback);
authRouter.post('/refresh', refresh);
authRouter.post('/logout', logout);
authRouter.get('/me', requireAuth, me);

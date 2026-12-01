import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { errorHandler, notFound } from './middlewares/errorHandler';
import { globalLimiter } from './middlewares/rateLimit';
import { apiRouter } from './routes';

export const app = express();

// Phía sau Vercel rewrite + Render proxy: cần để req.ip / rate-limit / cookie Secure đúng.
app.set('trust proxy', env.TRUST_PROXY_HOPS);
app.disable('x-powered-by');

app.use(helmet());
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
app.use(globalLimiter);

// Không cần CORS: frontend gọi /api cùng origin nhờ Vercel rewrite (xem apps/web/vercel.json)
app.use('/api', apiRouter);

app.use(notFound);
app.use(errorHandler);

import { z } from 'zod';

/** Query Google gửi về callback: thành công có code+state, người dùng bấm "Từ chối" thì có error. */
export const googleCallbackQuerySchema = z.object({
  code: z.string().min(1).max(2048).optional(),
  state: z.string().min(1).max(256).optional(),
  error: z.string().max(256).optional(),
});

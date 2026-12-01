# Smart Expense Splitter

Monorepo: `apps/api` (Express + Prisma) · `apps/web` (React/Vite — sẽ khởi tạo ở bước sau, hiện mới có `vercel.json`).

## Chạy backend (local)

```bash
npm install                                  # tại thư mục gốc
cp apps/api/.env.example apps/api/.env       # điền DATABASE_URL, DIRECT_URL, Google, 2 secret
cd apps/api
npx prisma generate
npx prisma migrate deploy                    # áp dụng migration đã có (gồm partial index + CHECK)
npm run dev                                  # http://localhost:4000
npm test                                     # Vitest
```

## Google OAuth2 (Google Cloud Console → Credentials → OAuth client ID, Web)

Authorized redirect URIs (phải khớp `${FRONTEND_URL}/api/auth/google/callback`):
- `http://localhost:5173/api/auth/google/callback` (dev, qua Vite proxy)
- `https://<ten-mien-vercel>/api/auth/google/callback` (production)

Dev: Vite cần proxy `/api` về API (thêm khi tạo `apps/web`):
```ts
server: { proxy: { '/api': 'http://localhost:4000' } }
```

### Test nhanh khi chưa có frontend
Đặt `FRONTEND_URL=http://localhost:4000`, thêm redirect URI `http://localhost:4000/api/auth/google/callback` vào Google Console, mở
`http://localhost:4000/api/auth/google` → đăng nhập xong sẽ bị đưa về `/` (404 JSON là bình thường, cookie đã được set). Sau đó ở DevTools Console:
```js
await (await fetch('/api/auth/refresh', { method: 'POST' })).json()   // => { accessToken, user }
```

## Deploy

- **Render** (Root Directory `apps/api`): Build `npm install && npm run build` · Start `npm start` (chạy `prisma migrate deploy` rồi `node dist/server.js`). Đặt đủ biến môi trường như `.env.example`, `NODE_ENV=production`.
- **Vercel** (Root Directory `apps/web`): sửa `YOUR-API-NAME` trong `apps/web/vercel.json` thành tên service Render.

## Thay đổi schema về sau
`npx prisma migrate dev --create-only --name <ten>` → chỉnh SQL nếu cần → `npx prisma migrate deploy`.

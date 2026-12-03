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

## API Bước 2 — Nhóm & Claim (mọi route cần `Authorization: Bearer <accessToken>`)

| Method | Đường dẫn | Quyền | Khóa nhóm |
|---|---|---|---|
| GET | `/api/groups?status=ACTIVE\|ARCHIVED` | thành viên | — |
| POST | `/api/groups` `{name}` | đăng nhập | — (nhóm mới) |
| POST | `/api/groups/join` `{code}` | đăng nhập | `FOR SHARE` |
| GET | `/api/groups/:groupId` | thành viên | — |
| PATCH | `/api/groups/:groupId` `{name}` | Admin | `FOR UPDATE` |
| POST | `/api/groups/:groupId/archive` | Admin | `FOR UPDATE` |
| POST | `/api/groups/:groupId/reopen` | Admin | `FOR UPDATE` (riêng, không check ACTIVE) |
| POST | `/api/groups/:groupId/invite/regenerate` | Admin | `FOR UPDATE` |
| GET | `/api/groups/:groupId/members` | thành viên | — |
| POST | `/api/groups/:groupId/members/virtual` `{displayName}` | thành viên | `FOR SHARE` |
| DELETE | `/api/groups/:groupId/members/:memberId` | Admin, hoặc tự rời | `FOR UPDATE` |
| POST | `/api/groups/:groupId/claims` `{targetMemberId}` | thành viên | `FOR SHARE` |
| GET | `/api/groups/:groupId/claims?status=` | Admin: tất cả · thường: của mình | — |
| POST | `/api/groups/:groupId/claims/:claimId/approve` | Admin | `FOR SHARE` + UPDATE nguyên tử |
| POST | `/api/groups/:groupId/claims/:claimId/reject` | Admin | `FOR SHARE` |

Lỗi trả dạng `{ "error": { "code", "message" } }`. Mã mời (`invite`) chỉ hiện trong chi tiết nhóm cho Admin; link mời do frontend ghép: `${origin}/join/<code>`.

## API Bước 3 — Hóa đơn & Upload ảnh

| Method | Đường dẫn | Ghi chú |
|---|---|---|
| GET | `/api/groups/:groupId/expenses?limit=&cursor=` | phân trang keyset, trả `nextCursor` |
| POST | `/api/groups/:groupId/expenses` | `FOR SHARE`; kiểm tra + khóa 100% `member_id` |
| GET | `/api/groups/:groupId/expenses/:expenseId` | có cờ `locked` (hóa đơn chứa thành viên đã ẩn) |
| PUT | `/api/groups/:groupId/expenses/:expenseId` | body có `version`; sai version => 409 `VERSION_CONFLICT` |
| DELETE | `/api/groups/:groupId/expenses/:expenseId?version=N` | xóa mềm theo version |
| POST | `/api/groups/:groupId/receipts` | multipart, trường `file`, tối đa 3 MB, JPEG/PNG/WebP; trả `{ url }` |

Payload hóa đơn (`splitType` = `EQUAL` | `SHARE` | `EXACT`):
```jsonc
{ "title": "Ăn tối", "totalAmount": 300000, "paidByMemberId": "<uuid>", "receiptImageUrl": null,
  "splitType": "SHARE", "splits": [ { "memberId": "<uuid>", "weight": 2 } ] }   // EQUAL: {memberId}  ·  EXACT: {memberId, amount}
```
Luồng ảnh: client nén (200–500 KB) -> `POST .../receipts` -> nhận `url` -> gắn vào `receiptImageUrl` khi tạo/sửa hóa đơn.
Cần thêm 3 biến `CLOUDINARY_*` vào `.env` (xem `.env.example`). `npm run test:coverage` bắt buộc phủ 100% thư mục `src/domain`.

## API Bước 4 — Sổ cái & tối ưu giao dịch

`GET /api/groups/:groupId/balances` (thành viên) → `{ algorithm: "DP" | "GREEDY", members: [{ memberId, displayName, isActive, isVirtual, isMe, net, effectiveNet }], suggestedTransfers: [{ from, to, amount }] }`

- Không có cột số dư trong DB: luôn tính khi đọc, trong transaction `REPEATABLE READ` (snapshot nhất quán).
- `net` = trả − chịu + settlement **CONFIRMED**; `effective_net` = `net` + settlement **PENDING/DISPUTED** (không tính `AWAITING_PROOF`). Luôn assert Σ = 0.
- Gợi ý chuyển tiền tính trên `effective_net`: `n <= DP_THRESHOLD` (mặc định 18, biến môi trường) dùng Bitmask DP O(n·2^n), lớn hơn dùng Greedy O(n log n).
- Case phản chứng `+5,+4,-4,-3,-2`: Greedy 4 lệnh, DP 3 lệnh (xem `src/domain/settleOptimizer.test.ts`).

## API Bước 5 — Thanh toán & VietQR (state machine `settlements`)

| Method | Đường dẫn | Ai | Ghi chú |
|---|---|---|---|
| GET | `/api/groups/:groupId/settlements?scope=active\|history` | thành viên | bản nháp chỉ hiện cho người trả & chưa quá 24h; `actions` = hành động được phép |
| POST | `/api/groups/:groupId/settlements` `{payerMemberId, receiverMemberId, amount, method}` | người trả (Admin tạo hộ người trả ảo) | `QR`: upsert nguyên tử bản nháp; `CASH`: tạo thẳng `PENDING` |
| POST | `.../settlements/:id/submit` `{proofImageUrl}` | người trả | `AWAITING_PROOF → PENDING` (ảnh tải qua `/receipts`) |
| POST | `.../settlements/:id/cancel` | người trả / Admin | xem bảng quyền trong `settlementMachine.ts` |
| POST | `.../settlements/:id/confirm` | người nhận (Admin hộ nếu người nhận ảo) | `PENDING/DISPUTED → CONFIRMED` |
| POST | `.../settlements/:id/dispute` `{reason}` | người nhận | `PENDING → DISPUTED` |
| POST | `.../settlements/:id/reject` `{reason}` | người nhận | `PENDING/DISPUTED → REJECTED` |
| PUT | `/api/users/me/bank` `{bankCode, bankAccountNumber}` | chính mình | để người khác tạo được VietQR trả cho bạn |

`GET /balances` giờ có thêm `canReceiveQr` cho từng thành viên. Chạy frontend: `npm run dev:web` (Vite proxy `/api` → `localhost:4000`), build: `npm run build:web`.

## Bước 6 — Giao diện cốt lõi (`apps/web`)

| Đường dẫn | Nội dung |
|---|---|
| `/` | Danh sách nhóm, **tạo nhóm**, **tham gia bằng link/mã mời** |
| `/join/:code` | Mở từ link mời; chưa đăng nhập thì nhớ link, đăng nhập Google xong quay lại |
| `/groups/:id/expenses` | **Tab Hóa đơn**: danh sách (phân trang), thêm/sửa/xóa; chia đều · theo tỷ trọng · số tiền cụ thể; xem trước phần chia; upload ảnh hóa đơn (nén ≤ 500 KB) |
| `/groups/:id/balances` | **Tab Số dư**: `net` vs `effective_net` từng người (thanh phân kỳ) + giải thích trực quan Bitmask DP, so với Greedy, kèm ví dụ `+5,+4,-4,-3,-2` |
| `/groups/:id/settle` | **Tab Tất toán**: 2 khối "Bạn cần trả" / "Bạn cần nhận", VietQR, tải chứng từ |
| `/groups/:id/members` | **Tab Thành viên**: link mời, thành viên ảo, ẩn/rời nhóm, **claim hồ sơ ảo** (gửi / Admin duyệt), lưu trữ / mở lại nhóm |

Kiểm thử frontend: `npm run test:web` (86+ test: logic form, đối chiếu chia dư và Greedy với thuật toán của server, render từng tab, và tương tác thật bằng jsdom).
Khi deploy lên Vercel, `vercel.json` đã có rewrite SPA nên link `/join/<mã>` mở trực tiếp được.

## Bước 7 — Hardening, CI, deploy

- **Integration test với PostgreSQL thật** (`apps/api/src/integration`, 101 test): mỗi file test tạo một database tạm, áp dụng đúng các file `migration.sql`, rồi chạy service/route NGUYÊN BẢN.
  Gồm: ràng buộc DB (partial index, CHECK, BIGINT), khóa `FOR SHARE/UPDATE` và deadlock, nhóm/claim, hóa đơn (optimistic locking), state machine thanh toán, retry `reference_code` trên lỗi 23505 thật, sổ cái, và HTTP đầu-cuối. Nhiều test chạy race condition thật bằng truy vấn đồng thời.
  Chạy local: `docker run -d -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:16` rồi `npm run test:integration` (thêm `INTEGRATION_ENGINE=default` để dùng đúng engine Prisma như production, giống CI).
- **GitHub Actions** (`.github/workflows/ci.yml`): `api` (typecheck, unit + coverage domain 100%, build, `prisma migrate deploy`, integration trên service Postgres 16), `web`, `scripts`, `schema-drift` (tham khảo).
- **Deploy**: `render.yaml` (Blueprint), `docs/DEPLOY.md` (từng bước + smoke test + xử lý lỗi), `npm run set-api-url -- <URL Render>` điền `apps/web/vercel.json`; build Vercel tự thất bại nếu còn placeholder.
- **Cứng hóa**: production bắt buộc `FRONTEND_URL` dạng https; chặn file không có chữ ký JPEG/PNG/WebP trước khi vào `file-type` (lỗ hổng GHSA-5v7r-6r5c-r473); `parseUniqueViolation` hiểu cả 2 dạng lỗi của Prisma (engine Rust và driver adapter).

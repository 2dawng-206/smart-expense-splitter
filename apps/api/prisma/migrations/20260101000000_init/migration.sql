-- CreateEnum
CREATE TYPE "GroupStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "MemberRole" AS ENUM ('ADMIN', 'MEMBER');

-- CreateEnum
CREATE TYPE "ClaimStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SplitType" AS ENUM ('EQUAL', 'EXACT', 'SHARE');

-- CreateEnum
CREATE TYPE "SettlementMethod" AS ENUM ('QR', 'CASH');

-- CreateEnum
CREATE TYPE "SettlementStatus" AS ENUM ('AWAITING_PROOF', 'PENDING', 'CONFIRMED', 'DISPUTED', 'REJECTED', 'CANCELLED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "avatar_url" TEXT,
    "bank_code" TEXT,
    "bank_account_number" TEXT,
    "refresh_token_hash" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "groups" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "invite_code" TEXT NOT NULL,
    "invite_expires_at" TIMESTAMPTZ(6) NOT NULL,
    "status" "GroupStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_members" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "group_id" UUID NOT NULL,
    "user_id" UUID,
    "display_name" TEXT NOT NULL,
    "role" "MemberRole" NOT NULL DEFAULT 'MEMBER',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "group_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "member_claims" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "group_id" UUID NOT NULL,
    "target_member_id" UUID NOT NULL,
    "claimant_user_id" UUID NOT NULL,
    "status" "ClaimStatus" NOT NULL DEFAULT 'PENDING',
    "reviewed_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "group_id" UUID NOT NULL,
    "paid_by_member_id" UUID NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "updated_by_user_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "total_amount" BIGINT NOT NULL,
    "split_type" "SplitType" NOT NULL,
    "receipt_image_url" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_splits" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "expense_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "share_weight" INTEGER NOT NULL DEFAULT 1,
    "owed_amount" BIGINT NOT NULL,

    CONSTRAINT "expense_splits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settlements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "group_id" UUID NOT NULL,
    "payer_member_id" UUID NOT NULL,
    "receiver_member_id" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "method" "SettlementMethod" NOT NULL,
    "reference_code" TEXT,
    "proof_image_url" TEXT,
    "status" "SettlementStatus" NOT NULL,
    "status_reason" TEXT,
    "created_by_user_id" UUID NOT NULL,
    "confirmed_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submitted_at" TIMESTAMPTZ(6),
    "confirmed_at" TIMESTAMPTZ(6),

    CONSTRAINT "settlements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "groups_invite_code_key" ON "groups"("invite_code");

-- CreateIndex
CREATE INDEX "group_members_group_id_idx" ON "group_members"("group_id");

-- CreateIndex
CREATE INDEX "group_members_user_id_idx" ON "group_members"("user_id");

-- CreateIndex
CREATE INDEX "member_claims_group_id_status_idx" ON "member_claims"("group_id", "status");

-- CreateIndex
CREATE INDEX "member_claims_target_member_id_idx" ON "member_claims"("target_member_id");

-- CreateIndex
CREATE INDEX "expenses_group_id_deleted_at_idx" ON "expenses"("group_id", "deleted_at");

-- CreateIndex
CREATE INDEX "expenses_paid_by_member_id_idx" ON "expenses"("paid_by_member_id");

-- CreateIndex
CREATE INDEX "expense_splits_member_id_idx" ON "expense_splits"("member_id");

-- CreateIndex
CREATE UNIQUE INDEX "expense_splits_expense_id_member_id_key" ON "expense_splits"("expense_id", "member_id");

-- CreateIndex
CREATE UNIQUE INDEX "settlements_reference_code_key" ON "settlements"("reference_code");

-- CreateIndex
CREATE INDEX "settlements_group_id_status_idx" ON "settlements"("group_id", "status");

-- CreateIndex
CREATE INDEX "settlements_payer_member_id_idx" ON "settlements"("payer_member_id");

-- CreateIndex
CREATE INDEX "settlements_receiver_member_id_idx" ON "settlements"("receiver_member_id");

-- AddForeignKey
ALTER TABLE "groups" ADD CONSTRAINT "groups_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_members" ADD CONSTRAINT "group_members_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_members" ADD CONSTRAINT "group_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_claims" ADD CONSTRAINT "member_claims_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_claims" ADD CONSTRAINT "member_claims_target_member_id_fkey" FOREIGN KEY ("target_member_id") REFERENCES "group_members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_claims" ADD CONSTRAINT "member_claims_claimant_user_id_fkey" FOREIGN KEY ("claimant_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_claims" ADD CONSTRAINT "member_claims_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_paid_by_member_id_fkey" FOREIGN KEY ("paid_by_member_id") REFERENCES "group_members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_updated_by_user_id_fkey" FOREIGN KEY ("updated_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_splits" ADD CONSTRAINT "expense_splits_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_splits" ADD CONSTRAINT "expense_splits_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "group_members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_payer_member_id_fkey" FOREIGN KEY ("payer_member_id") REFERENCES "group_members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_receiver_member_id_fkey" FOREIGN KEY ("receiver_member_id") REFERENCES "group_members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_confirmed_by_user_id_fkey" FOREIGN KEY ("confirmed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================================
-- PHẦN VIẾT TAY (Prisma không biểu diễn được partial index và CHECK constraint)
-- ============================================================================

-- Partial unique index ------------------------------------------------------

-- 1. Một user chỉ có tối đa 1 dòng ACTIVE trong mỗi nhóm (rời rồi vào lại => dòng cũ is_active=false)
CREATE UNIQUE INDEX "uq_member_user_active"
    ON "group_members" ("group_id", "user_id")
    WHERE "user_id" IS NOT NULL AND "is_active" = true;

-- 2. Mỗi cặp (payer -> receiver) chỉ có tối đa 1 bản nháp QR đang chờ chứng từ.
--    Câu INSERT ... ON CONFLICT (...) WHERE status = 'AWAITING_PROOF' phải khớp đúng predicate này.
CREATE UNIQUE INDEX "uq_one_draft_per_pair"
    ON "settlements" ("group_id", "payer_member_id", "receiver_member_id")
    WHERE "status" = 'AWAITING_PROOF';

-- 3. Một user chỉ có tối đa 1 yêu cầu nhận hồ sơ (claim) PENDING trong mỗi nhóm
CREATE UNIQUE INDEX "uq_one_pending_claim_per_user_group"
    ON "member_claims" ("group_id", "claimant_user_id")
    WHERE "status" = 'PENDING';

-- CHECK constraints ---------------------------------------------------------

-- Thành viên ảo (user_id NULL) không bao giờ là ADMIN
ALTER TABLE "group_members"
    ADD CONSTRAINT "ck_group_members_virtual_not_admin"
    CHECK ("user_id" IS NOT NULL OR "role" = 'MEMBER');

-- Không tự trả cho chính mình; số tiền 1 .. 10 tỷ VND
ALTER TABLE "settlements"
    ADD CONSTRAINT "ck_settlements_distinct_parties"
    CHECK ("payer_member_id" <> "receiver_member_id");

ALTER TABLE "settlements"
    ADD CONSTRAINT "ck_settlements_amount_range"
    CHECK ("amount" > 0 AND "amount" <= 10000000000);

ALTER TABLE "expenses"
    ADD CONSTRAINT "ck_expenses_total_amount_range"
    CHECK ("total_amount" > 0 AND "total_amount" <= 10000000000);

ALTER TABLE "expense_splits"
    ADD CONSTRAINT "ck_expense_splits_values"
    CHECK ("owed_amount" >= 0 AND "share_weight" >= 1);

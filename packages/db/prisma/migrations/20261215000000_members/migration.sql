ALTER TABLE "response" ADD COLUMN "memberUserId" TEXT,
ADD COLUMN "claimTokenHash" TEXT,
ADD COLUMN "claimExpiresAt" TIMESTAMP(3);

ALTER TABLE "partialResponse" ADD COLUMN "memberUserId" TEXT;

CREATE UNIQUE INDEX "response_claimTokenHash_key" ON "response"("claimTokenHash");
CREATE INDEX "response_memberUserId_submittedAt_idx" ON "response"("memberUserId", "submittedAt");
CREATE INDEX "partialResponse_memberUserId_formId_idx" ON "partialResponse"("memberUserId", "formId");

ALTER TABLE "response" ADD CONSTRAINT "response_memberUserId_fkey" FOREIGN KEY ("memberUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "partialResponse" ADD CONSTRAINT "partialResponse_memberUserId_fkey" FOREIGN KEY ("memberUserId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

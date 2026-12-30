DROP INDEX "uploadedFile_storageKey_key";

CREATE INDEX "uploadedFile_storageKey_idx" ON "uploadedFile"("storageKey");

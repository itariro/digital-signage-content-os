INSERT INTO "sync_checkpoints" ("id", "scope", "cursor", "updated_at")
SELECT 'frame-kind:' || f."identifier", 'frame-kind', 'virtual', f."updated_at"
FROM "frame_documents" f
WHERE f."identifier" <> 'canvas-library'
  AND NOT EXISTS (SELECT 1 FROM "instances" i WHERE i."id" = f."identifier")
  AND NOT EXISTS (
    SELECT 1 FROM "audit_log" a
    WHERE a."action" = 'revoke_instance' AND a."target_id" = f."identifier"
  )
ON CONFLICT ("id") DO NOTHING;

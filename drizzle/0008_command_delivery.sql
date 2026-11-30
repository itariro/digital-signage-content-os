ALTER TABLE "instance_commands" ADD COLUMN IF NOT EXISTS "delivered_at" timestamptz;

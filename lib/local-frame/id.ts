export function localFrameId(): string {
  return process.env.INSTANCE_ID ?? 'home'
}

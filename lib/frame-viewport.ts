import { FRAME_HEIGHT, FRAME_WIDTH } from '@/lib/types'

export function resolveFrameViewport(width: number, height: number, orientation?: boolean) {
  const landscape = orientation ?? width > height
  const frameWidth = landscape ? FRAME_HEIGHT : FRAME_WIDTH
  const frameHeight = landscape ? FRAME_WIDTH : FRAME_HEIGHT
  const scale = Math.min(width / frameWidth, height / frameHeight)

  return {
    landscape,
    scale,
    width: frameWidth * scale,
    height: frameHeight * scale,
  }
}

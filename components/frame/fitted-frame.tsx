'use client'

import type { ReactNode } from 'react'
import type { resolveFrameViewport } from '@/lib/frame-viewport'
import { FRAME_HEIGHT, FRAME_WIDTH } from '@/lib/types'

export type FrameViewportFit = ReturnType<typeof resolveFrameViewport>

export function FittedFrameViewport({
  viewport,
  className = 'relative overflow-hidden',
  children,
}: {
  viewport: FrameViewportFit
  className?: string
  children: ReactNode
}) {
  const { landscape, scale } = viewport
  return (
    <div className={className} style={{ width: viewport.width, height: viewport.height }}>
      <div
        className="absolute left-1/2 top-1/2"
        style={{
          width: FRAME_WIDTH * scale,
          height: FRAME_HEIGHT * scale,
          transform: `translate(-50%, -50%)${landscape ? ' rotate(90deg)' : ''}`,
          transformOrigin: 'center',
        }}
      >
        {children}
      </div>
    </div>
  )
}

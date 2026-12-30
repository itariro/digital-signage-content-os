'use client'

import { useEffect, useState } from 'react'
import type { CanvasClock } from '@/lib/canvas/clock'
import type { CanvasRenderModel } from '@/lib/canvas/render-model'
import { scheduleCanvasDeadline } from '@/lib/canvas/stage'
import { fontStack } from '@/lib/fonts'

export function IdentifyOverlay({
  model,
  clock,
  syncedNow,
  frameId,
}: {
  model: CanvasRenderModel
  clock: CanvasClock
  syncedNow: () => number
  frameId: string
}) {
  const identify = model.identify
  const [visible, setVisible] = useState(true)

  useEffect(() => {
    setVisible(true)
    if (!identify) return
    if (syncedNow() >= identify.until) {
      setVisible(false)
      return
    }
    return scheduleCanvasDeadline({
      deadline: identify.until,
      syncedNow,
      setTimer: (callback, delay) => window.setTimeout(callback, delay),
      clearTimer: (handle) => window.clearTimeout(handle),
      onDue: () => setVisible(false),
    })
  }, [identify?.until, syncedNow])

  if (!identify || !visible) return null

  const line = {
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap' as const,
  }

  return (
    <div
      className="pointer-events-none absolute inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-black/70 text-center"
      style={{ gap: 'clamp(2px, 1.4cqmin, 20px)', padding: '0 4cqmin' }}
    >
      <div
        style={{
          fontFamily: fontStack('bebas'),
          fontSize: '48cqmin',
          lineHeight: 0.9,
          color: '#ffffff',
          textShadow: '0 12px 48px rgba(0,0,0,0.55)',
        }}
      >
        {identify.marker}
      </div>
      <div style={{ ...line, fontFamily: fontStack('grotesk'), fontSize: 'clamp(10px, 5cqmin, 44px)', fontWeight: 600, color: '#e2e8f0' }}>
        {identify.label ?? identify.frameId ?? frameId} · {identify.frameId ?? frameId}
      </div>
      <div style={{ ...line, fontFamily: fontStack('grotesk'), fontSize: 'clamp(9px, 3.4cqmin, 32px)', color: '#f8fafc' }}>
        {identify.canvasName}
      </div>
      <div style={{ ...line, fontFamily: fontStack('mono'), fontSize: 'clamp(8px, 2.8cqmin, 26px)', color: '#cbd5e1' }}>
        {`Frame ${identify.marker} of ${identify.count}`}
      </div>
      <div style={{ ...line, fontFamily: fontStack('mono'), fontSize: 'clamp(7px, 2.4cqmin, 22px)', color: '#94a3b8' }}>
        {model.slotRect ?? 'No slot rectangle'} · Clock {clock.osDisciplined ? 'OS' : clock.quality}
      </div>
    </div>
  )
}

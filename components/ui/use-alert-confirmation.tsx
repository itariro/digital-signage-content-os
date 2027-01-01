'use client'

import { useCallback, useRef, useState } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

type ConfirmationRequest = {
  title: string
  description: string
  confirmLabel: string
  destructive?: boolean
  onConfirm: () => void | Promise<void>
  onCancel?: () => void
}

export function useAlertConfirmation() {
  const [request, setRequest] = useState<ConfirmationRequest | null>(null)
  const requestRef = useRef<ConfirmationRequest | null>(null)

  const requestConfirmation = useCallback((next: ConfirmationRequest) => {
    requestRef.current = next
    setRequest(next)
  }, [])

  const finish = useCallback((confirmed: boolean) => {
    const current = requestRef.current
    if (!current) return

    requestRef.current = null
    setRequest(null)
    if (confirmed) {
      void current.onConfirm()
    } else {
      current.onCancel?.()
    }
  }, [])

  const confirmationDialog = (
    <AlertDialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) finish(false)
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{request?.title}</AlertDialogTitle>
          <AlertDialogDescription>{request?.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => finish(false)}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant={request?.destructive ? 'destructive' : 'default'}
            onClick={() => finish(true)}
          >
            {request?.confirmLabel ?? 'Continue'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )

  return { requestConfirmation, confirmationDialog }
}

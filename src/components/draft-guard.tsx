import { useEffect, useState } from 'react'
import { Button } from './ui/button'
import { AlertDialog, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from './ui/dialog'

/** Protect explicitly edited form values. Never leave a screen while a write is in flight. */
export function useDraftGuard(dirty: boolean, busy: boolean) {
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null)

  useEffect(() => {
    if (!dirty && !busy) return
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [dirty, busy])

  function requestLeave(leave: () => void) {
    if (busy) return
    if (!dirty) leave()
    else setPendingLeave(() => leave)
  }

  function discard() {
    const leave = pendingLeave
    setPendingLeave(null)
    leave?.()
  }

  const dialog = <AlertDialog open={pendingLeave !== null} onOpenChange={(open) => { if (!open) setPendingLeave(null) }}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Zahodit změny?</AlertDialogTitle>
        <AlertDialogDescription>Rozpracované změny se neuloží.</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogClose render={<Button variant="secondary" />}>Pokračovat v úpravách</AlertDialogClose>
        <Button variant="destructive" onClick={discard}>Zahodit změny</Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
  return { requestLeave, dialog }
}

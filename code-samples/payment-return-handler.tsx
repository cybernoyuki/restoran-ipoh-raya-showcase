// Excerpt from a private production codebase — shared for portfolio review only.
// © 2026 All rights reserved. Not licensed for reuse.

'use client'

import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { useAppStore, useCartStore } from '@/store/use-store'
import { getLatestOrder } from '@/lib/latest-order'
import { t, type Language } from '@/lib/i18n'

// ─── Payment Return Handler ───────────────────────────────────────
// Invisible component mounted on the homepage. When a customer comes
// back from the HitPay checkout (redirect_url = /?payment_return=1,
// HitPay appends &payment_request_id=...&status=...), it:
//   1. cleans the query string from the URL,
//   2. on success: clears the cart, syncs payment state with the
//      server (which polls HitPay directly if the webhook hasn't
//      landed — crucial on localhost), and opens the order tracker,
//   3. on failure/cancel: keeps the cart and tells the customer.

export default function PaymentReturnHandler() {
  const setShowTracker = useAppStore((s) => s.setShowTracker)
  const language = useAppStore((s) => s.language) as Language
  const clearCart = useCartStore((s) => s.clearCart)
  const ranRef = useRef(false)

  useEffect(() => {
    if (ranRef.current) return
    ranRef.current = true

    const params = new URLSearchParams(window.location.search)
    if (!params.has('payment_return')) return

    const hitpayStatus = params.get('status') || ''

    // Remove payment params from the address bar (also prevents re-trigger on refresh)
    window.history.replaceState({}, '', window.location.pathname)

    const latest = getLatestOrder()

    if (hitpayStatus !== 'completed') {
      toast.error(t(language, 'payment.notCompleted'), { duration: 8000 })
      return
    }

    clearCart()
    toast.success(t(language, 'payment.received'), { duration: 6000 })

    if (!latest) return

    // Sync payment state with the server, retrying briefly in case the
    // webhook/HitPay status needs a few seconds to settle.
    let attempts = 0
    let cancelled = false

    const sync = async () => {
      attempts++
      try {
        const query = new URLSearchParams({
          orderNumber: latest.orderNumber,
          phone: latest.phoneLast4,
        })
        const res = await fetch(`/api/payments/status?${query}`, {
          cache: 'no-store',
        })
        if (res.ok) {
          const data = await res.json()
          if (data.paymentStatus && data.paymentStatus !== 'pending') return // settled
        }
      } catch {
        // network hiccup — retry below
      }
      if (!cancelled && attempts < 15) setTimeout(sync, 4000)
    }

    sync()
    // Show the tracker straight away — it auto-fills from the saved order
    setShowTracker(true)

    return () => {
      cancelled = true
    }
  }, [setShowTracker, clearCart, language])

  return null
}

// Excerpt from a private production codebase — shared for portfolio review only.
// © 2026 All rights reserved. Not licensed for reuse.

import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { verifyWebhookHmac, refundPayment, isHitPayConfigured } from '@/lib/hitpay'
import { broadcastPush } from '@/lib/web-push'

// POST /api/payments/hitpay/webhook
// HitPay calls this after a customer pays (form-urlencoded, HMAC-signed).
// Fields: payment_id, payment_request_id, reference_number, amount, currency,
// status ("completed" | "failed"), hmac.
export async function POST(request: NextRequest) {
  try {
    const form = await request.formData()
    const fields: Record<string, string> = {}
    form.forEach((value, key) => {
      if (typeof value === 'string') fields[key] = value
    })

    if (!verifyWebhookHmac(fields)) {
      console.warn('[hitpay webhook] invalid signature — ignoring')
      return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
    }

    const requestId = fields.payment_request_id || ''
    const reference = fields.reference_number || ''

    // Look up the order by the payment request id (primary) or order number
    const order = await db.order.findFirst({
      where: requestId
        ? { hitpayRequestId: requestId }
        : { orderNumber: reference },
      include: { items: true },
    })

    if (!order) {
      // Unknown order — acknowledge so HitPay doesn't retry forever
      console.warn(`[hitpay webhook] no order for request ${requestId} / ref ${reference}`)
      return NextResponse.json({ received: true })
    }

    if (fields.status === 'failed') {
      if (order.paymentStatus === 'pending') {
        await db.order.update({
          where: { id: order.id },
          data: { paymentStatus: 'failed' },
        })
      }
      return NextResponse.json({ received: true })
    }

    if (fields.status !== 'completed') {
      return NextResponse.json({ received: true })
    }

    // Defense: the paid amount must match the order total
    const paidAmount = Number(fields.amount)
    if (!Number.isFinite(paidAmount) || Math.abs(paidAmount - order.total) > 0.01) {
      console.error(
        `[hitpay webhook] amount mismatch for ${order.orderNumber}: paid ${fields.amount}, expected ${order.total}`
      )
      return NextResponse.json({ received: true })
    }

    // Late payment on an already-cancelled order (e.g. 30-min auto-cancel
    // fired first) → refund immediately so no money is kept for a dead order.
    if (order.status === 'cancelled') {
      if (isHitPayConfigured() && fields.payment_id) {
        try {
          await refundPayment(fields.payment_id, order.total)
          await db.order.update({
            where: { id: order.id },
            data: { paymentStatus: 'refunded', hitpayPaymentId: fields.payment_id },
          })
          console.warn(`[hitpay webhook] late payment on cancelled ${order.orderNumber} — auto-refunded`)
        } catch (err) {
          console.error(`[hitpay webhook] late payment on cancelled ${order.orderNumber} — REFUND FAILED, refund manually:`, err)
          await db.order.update({
            where: { id: order.id },
            data: { paymentStatus: 'paid', hitpayPaymentId: fields.payment_id },
          })
        }
      }
      return NextResponse.json({ received: true })
    }

    // Normal path: mark paid once (webhook + poll fallback may race — last write is identical)
    if (order.paymentStatus !== 'paid') {
      await db.order.update({
        where: { id: order.id },
        data: { paymentStatus: 'paid', hitpayPaymentId: fields.payment_id || null },
      })

      // Now that money is in, alert the owner's phone
      broadcastPush({
        title: 'Order PAID 💰',
        body: `${order.orderNumber} · RM ${order.total.toFixed(2)} · ${order.type === 'delivery' ? 'Delivery' : 'Pickup'} · ${order.customerName} — accept or reject now`,
        icon: '/icon.svg',
        badge: '/icon.svg',
        tag: 'new-order',
        data: { url: '/admin/live' },
      }).catch(() => {
        // push is an enhancement, not critical
      })
    }

    return NextResponse.json({ received: true })
  } catch (error) {
    console.error('[hitpay webhook] error:', error)
    // 500 → HitPay retries later, which is what we want on transient errors
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 })
  }
}

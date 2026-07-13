// Excerpt from a private production codebase — shared for portfolio review only.
// © 2026 All rights reserved. Not licensed for reuse.

import crypto from 'crypto'

/**
 * HitPay payment gateway client (server-side only).
 *
 * API contract verified against HitPay's official PHP SDK (v1):
 *   - Base URLs:  https://api.hit-pay.com/v1  (live)
 *                 https://api.sandbox.hit-pay.com/v1  (sandbox)
 *   - Auth:       X-BUSINESS-API-KEY header, form-urlencoded bodies
 *   - Endpoints:  POST /payment-requests, GET|DELETE /payment-requests/{id},
 *                 POST /refund
 *   - Webhook:    form POST with hmac = HMAC-SHA256(concat of sorted
 *                 "{key}{value}" pairs, salt)
 *
 * Env vars: HITPAY_API_KEY, HITPAY_SALT, HITPAY_MODE (live|sandbox), SITE_URL
 */

const LIVE_BASE = 'https://api.hit-pay.com/v1'
const SANDBOX_BASE = 'https://api.sandbox.hit-pay.com/v1'

// Site payment method ids → HitPay payment_methods[] identifiers
// (identifiers from HitPay's official WooCommerce plugin method map)
const HITPAY_METHOD_MAP: Record<string, string> = {
  duitnow: 'duitnow',
  tng: 'touchngo',
  fpx: 'fpx',
  atome: 'atome',
}

function apiKey(): string {
  return (process.env.HITPAY_API_KEY || '').trim()
}

function salt(): string {
  return (process.env.HITPAY_SALT || '').trim()
}

function apiBase(): string {
  const mode = (process.env.HITPAY_MODE || 'sandbox').trim().toLowerCase()
  if (mode !== 'live' && apiKey().startsWith('live_')) {
    console.warn(
      '[hitpay] HITPAY_MODE is not "live" but the API key looks like a live key — check .env'
    )
  }
  return mode === 'live' ? LIVE_BASE : SANDBOX_BASE
}

export function isHitPayConfigured(): boolean {
  return Boolean(apiKey() && salt())
}

/** Public site origin used for redirect/webhook URLs (no trailing slash). */
export function siteUrl(): string {
  const raw =
    process.env.SITE_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    'http://localhost:3000'
  return raw.trim().replace(/\/+$/, '')
}

function headers(): Record<string, string> {
  return {
    'Content-Type': 'application/x-www-form-urlencoded',
    'X-BUSINESS-API-KEY': apiKey(),
    'X-Requested-With': 'XMLHttpRequest',
  }
}

export interface HitPayPaymentRequest {
  id: string
  url: string
  status: string
}

export interface HitPayPaymentStatus {
  id: string
  status: string // pending | completed | expired | ...
  payments?: Array<{ id: string; status: string; amount?: number | string }>
}

interface CreatePaymentInput {
  amount: number
  orderNumber: string
  customerName?: string
  customerEmail?: string | null
  customerPhone?: string
  /** Site payment method id (duitnow, tng, ...) */
  method?: string
}

async function hitpayFetch(
  path: string,
  init: { method: string; body?: URLSearchParams }
): Promise<Response> {
  return fetch(`${apiBase()}${path}`, {
    method: init.method,
    headers: headers(),
    body: init.body ? init.body.toString() : undefined,
    cache: 'no-store',
  })
}

/**
 * Creates a HitPay payment request and returns the hosted checkout URL.
 * If the requested payment method isn't activated on the HitPay account yet
 * (422 validation error), retries once without payment_methods so the
 * account's enabled methods are shown instead of failing the order.
 */
export async function createPaymentRequest(
  input: CreatePaymentInput
): Promise<HitPayPaymentRequest> {
  const build = (withMethod: boolean): URLSearchParams => {
    const body = new URLSearchParams()
    body.set('amount', input.amount.toFixed(2))
    body.set('currency', 'MYR')
    body.set('purpose', `Order ${input.orderNumber}`)
    body.set('reference_number', input.orderNumber)
    body.set('redirect_url', `${siteUrl()}/?payment_return=1`)
    // HitPay rejects localhost webhook URLs ("localhost not work for this
    // field"). In local dev we skip the webhook — /api/payments/status polls
    // HitPay directly, so payment confirmation still works end-to-end.
    const site = siteUrl()
    if (!/\/\/(localhost|127\.0\.0\.1)([:/]|$)/i.test(site)) {
      body.set('webhook', `${site}/api/payments/hitpay/webhook`)
    }
    if (input.customerName) body.set('name', input.customerName.slice(0, 100))
    if (input.customerEmail) body.set('email', input.customerEmail)
    if (input.customerPhone) body.set('phone', input.customerPhone)
    if (withMethod && input.method && HITPAY_METHOD_MAP[input.method]) {
      body.append('payment_methods[]', HITPAY_METHOD_MAP[input.method])
    }
    return body
  }

  let res = await hitpayFetch('/payment-requests', {
    method: 'POST',
    body: build(true),
  })

  // Method not activated on this HitPay account → fall back to account defaults
  if (res.status === 422) {
    const err = await res.text()
    if (/payment.method/i.test(err)) {
      console.warn(
        `[hitpay] method "${input.method}" not available on account — retrying with account defaults`
      )
      res = await hitpayFetch('/payment-requests', {
        method: 'POST',
        body: build(false),
      })
    } else {
      throw new Error(`HitPay create payment failed (422): ${err.slice(0, 300)}`)
    }
  }

  if (!res.ok) {
    const err = await res.text()
    throw new Error(
      `HitPay create payment failed (${res.status}): ${err.slice(0, 300)}`
    )
  }

  const data = (await res.json()) as HitPayPaymentRequest
  if (!data?.id || !data?.url) {
    throw new Error('HitPay create payment returned an unexpected response')
  }
  return data
}

/** Fetches the current status of a payment request (used as webhook fallback). */
export async function getPaymentRequestStatus(
  requestId: string
): Promise<HitPayPaymentStatus> {
  const res = await hitpayFetch(
    `/payment-requests/${encodeURIComponent(requestId)}`,
    { method: 'GET' }
  )
  if (!res.ok) {
    const err = await res.text()
    throw new Error(
      `HitPay get payment status failed (${res.status}): ${err.slice(0, 300)}`
    )
  }
  return (await res.json()) as HitPayPaymentStatus
}

/** Deletes an (unpaid) payment request. */
export async function deletePaymentRequest(requestId: string): Promise<void> {
  await hitpayFetch(`/payment-requests/${encodeURIComponent(requestId)}`, {
    method: 'DELETE',
  }).catch(() => {
    // best effort — an orphaned unpaid request expires on its own
  })
}

export interface HitPayRefund {
  id: string
  amount_refunded?: number | string
  status?: string
}

/** Refunds a completed payment (full or partial amount in RM). */
export async function refundPayment(
  paymentId: string,
  amount: number
): Promise<HitPayRefund> {
  const body = new URLSearchParams()
  body.set('payment_id', paymentId)
  body.set('amount', amount.toFixed(2))

  const res = await hitpayFetch('/refund', { method: 'POST', body })
  if (!res.ok) {
    const err = await res.text()
    throw new Error(`HitPay refund failed (${res.status}): ${err.slice(0, 300)}`)
  }
  return (await res.json()) as HitPayRefund
}

/**
 * Verifies a v1 webhook signature.
 * HitPay signs: HMAC-SHA256 over the concatenation of "{key}{value}" for
 * every posted field except "hmac", sorted by key — keyed with the salt.
 */
export function verifyWebhookHmac(fields: Record<string, string>): boolean {
  const receivedHmac = fields.hmac
  if (!receivedHmac || !salt()) return false

  const source = Object.keys(fields)
    .filter((k) => k !== 'hmac')
    .sort()
    .map((k) => `${k}${fields[k]}`)
    .join('')

  const expected = crypto
    .createHmac('sha256', salt())
    .update(source)
    .digest('hex')

  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(receivedHmac, 'utf8')
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

# Restoran Ipoh Raya — Production Restaurant Platform (Showcase)

> A full-stack ordering platform built for a real family-owned mamak restaurant in Ipoh, Malaysia — serving customers since 1991, now taking real online payments.

<p align="center">
  <img src="images/hero-kitchen.png" width="45%" alt="Kitchen" />
  <img src="images/nasi-kandar.png" width="45%" alt="Nasi Kandar" />
</p>

**⚠️ This is a portfolio showcase.** The full source code is **private** (it runs a live business). This repo contains the project overview, architecture, and a small set of representative code samples. Full code walk-through available in interviews — [contact me](https://github.com/cybernoyuki).

---

## What it is

A production web platform for **Restoran Ipoh Raya (Darul Ridzuan)** — not a demo, not a tutorial project. It handles real orders, real payments, and real refunds for a real restaurant, managed day-to-day by a non-technical owner through a custom admin panel.

| | |
|---|---|
| **Frontend** | 19 cinematic + functional sections, scroll-driven storytelling → working ordering system |
| **Ordering** | Cart, custom Nasi Kandar plate builder, combo meals, delivery radius validation |
| **Payments** | HitPay gateway (DuitNow QR / TnG eWallet) — pay-first flow with automatic refunds on rejection |
| **Bilingual** | Full English / Bahasa Melayu toggle — UI strings, menu items, categories |
| **Admin** | Live Orders PWA (accept/reject like Foodpanda), menu manager, availability scheduling, dashboards |
| **AI** | Customer chatbot + admin assistant with live business-data access |
| **PWA** | Installable, offline-capable, web-push order notifications |

## Engineering highlights

**Payments done properly.** Customers pay upfront on the gateway's hosted checkout. A signature-verified webhook (HMAC-SHA256, timing-safe comparison) marks orders paid; a polling fallback covers environments webhooks can't reach. Rejecting a paid order triggers an automatic refund via API. Late payments on auto-cancelled orders refund themselves. *(See `code-samples/hitpay-client.ts` and `hitpay-webhook-route.ts`.)*

**The server never trusts the client.** Prices are recomputed server-side from the database on every order — including composite items: combo meals and custom-built plates are priced from shared server-side definitions, so a tampered cart cannot set its own prices.

**Time-window availability with real guards.** Every menu item can have multiple daily availability windows (e.g. roti: 8–10 AM and 3–5 PM), all computed in Malaysia time regardless of server location. Validation happens at order submission — adding an item to the cart in-window and paying out-of-window is rejected with a human-readable message. Owner edits windows per item in the admin panel. *(See `code-samples/availability.ts` — pure, unit-tested functions.)*

**Security.** Scrypt password hashing, HMAC-signed session tokens with timing-safe verification, IP rate limiting on all public endpoints, CSP/HSTS security headers, server-side input validation with length caps, phone-verification on order tracking.

**Bilingual by design.** A typed dictionary system (`t(lang, key)`) covering 500+ UI strings, per-item and per-category translations in the database, `<html lang>` syncing, and bilingual validation errors.

## Order & payment flow

```
Customer orders  →  availability + shop-hours guards (server, Malaysia time)
      ↓
HitPay hosted checkout (DuitNow QR / TnG)  →  💸 payment captured
      ↓
Webhook (HMAC-verified) or status poll  →  order marked PAID
      ↓
Owner's Live Orders PWA (push notification 💰)
      ↓ Accept                       ↓ Reject (with reason)
Kitchen timer → auto-complete       Automatic refund via API
      ↓                              (DuitNow: instant)
Customer review prompt
```

## Tech stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 (App Router, Turbopack, standalone output) |
| UI | React 19 · Tailwind CSS v4 · shadcn/ui · Framer Motion |
| Data | Prisma ORM · SQLite (single-writer fits the workload) |
| Payments | HitPay API (payment requests, webhooks, refunds) |
| State | Zustand (persisted cart + UI store) |
| Auth | scrypt + HMAC-signed httpOnly cookie tokens |
| PWA | Custom service worker · Web Push (VAPID) |
| AI | DeepSeek (customer chatbot + admin assistant) |

## Code samples in this repo

| File | What it shows |
|---|---|
| [`availability.ts`](code-samples/availability.ts) | Pure timezone-aware scheduling logic — multiple windows per item, overnight windows, safe JSON parsing |
| [`hitpay-client.ts`](code-samples/hitpay-client.ts) | Payment gateway client — env-driven config, graceful degradation, defensive error handling |
| [`hitpay-webhook-route.ts`](code-samples/hitpay-webhook-route.ts) | Webhook security — HMAC verification, amount cross-checking, late-payment auto-refund edge case |
| [`payment-return-handler.tsx`](code-samples/payment-return-handler.tsx) | Client-side payment return UX — URL cleanup, retry polling, bilingual toasts |

---

<p align="center">
  <img src="images/roti-canai.png" width="30%" alt="Roti Canai" />
  <img src="images/teh-tarik.png" width="30%" alt="Teh Tarik" />
</p>

*All food photography AI-generated for this project. © 2026 — All rights reserved. This repository is for portfolio review only; the code samples are not licensed for reuse.*

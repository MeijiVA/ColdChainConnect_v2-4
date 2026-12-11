# ACDP – Cold Chain Connect

An operations dashboard for a cold-chain distribution business. It covers bookings and dispatch, inventory, deliveries, accounting, reports and sales forecasting, with role-based access for admins, staff, agents and drivers.

## Features

- **Dashboard** (`/`): quick actions (new booking, receive stock, reports), KPI cards (pending orders, active deliveries, low-stock products, receivables), a "Needs attention" panel and a sales forecast widget.
- **Information management**: products, customers, inventory and batches.
- **Booking & dispatch**: order fulfillment, deliveries, delivery history and agent returns.
- **Accounting**: invoices, receipts, payment verification, expenses, cash remittances and accounts receivable.
- **Reports**: sales and operational reports with Excel/PDF export.
- **Manage accounts**: staff, agents and drivers, with per-module permissions for staff.
- **Audit log**: a record of changes across the system.
- **Driver schedule & maintenance**: a mobile-friendly view for drivers.
- **Sales forecast assistant**: a chat assistant powered by Gemini.

## Roles

| Role   | Access                                                          |
| ------ | --------------------------------------------------------------- |
| Admin  | All modules                                                     |
| Staff  | Only the modules assigned in `module_permissions`               |
| Agent  | Booking & dispatch and search                                   |
| Driver | Delivery schedule and maintenance                               |

## Tech stack

- **Frontend**: React 18, React Router 6, TypeScript, Vite, TailwindCSS 3, Radix UI, TanStack Query, Recharts, Leaflet
- **Backend**: Express 5 (integrated with the Vite dev server), Drizzle ORM, PostgreSQL, JWT auth
- **Testing**: Vitest
- **Package manager**: pnpm

## Getting started

```bash
pnpm install
cp .env.example .env   # then fill in the values
pnpm db:push           # create the database schema
pnpm db:seed           # optional: load demo data
pnpm dev               # http://localhost:8080
```

### Environment variables

| Variable         | Description                                         |
| ---------------- | --------------------------------------------------- |
| `DATABASE_URL`   | PostgreSQL connection string                        |
| `JWT_SECRET`     | Secret used to sign auth tokens                     |
| `GEMINI_API_KEY` | Key for the sales forecast assistant                |
| `GEMINI_MODEL`   | Optional model override                             |
| `PORT`           | Server port (default `8080`)                        |

## Scripts

| Command                | Description                          |
| ---------------------- | ------------------------------------ |
| `pnpm dev`             | Start the client and server          |
| `pnpm build`           | Production build (client and server) |
| `pnpm start`           | Run the production server            |
| `pnpm test`            | Run Vitest tests                     |
| `pnpm typecheck`       | TypeScript validation                |
| `pnpm db:push`         | Apply the schema to the database     |
| `pnpm db:studio`       | Open Drizzle Studio                  |
| `pnpm db:seed`         | Seed demo data                       |
| `pnpm db:seed:history` | Seed historical sales data           |
| `pnpm db:reset`        | Reset the database                   |

## Project structure

```
client/      # React SPA (pages, components, hooks, lib)
server/      # Express API (routes, services, middleware, db, seed scripts)
shared/      # Types shared by client and server
```

API endpoints are prefixed with `/api/`. Backend details are in [README_BACKEND.md](./README_BACKEND.md).

## Deployment

Deploy with Netlify or Vercel. Set `DATABASE_URL`, `JWT_SECRET` and `GEMINI_API_KEY` in the hosting provider's environment settings.

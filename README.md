# Mzigo: parcel management for public transport operators

Replaces the paper parcel book. Senders, receivers and transport staff each get their own pages.

## What you need

- Node.js 22.12 or newer
- PostgreSQL 14 or newer, running

## Set it up

Run these inside the project folder.

```bash
npm install
npm run env          # creates .env
```

Open `.env` and put your PostgreSQL password in `DATABASE_URL`
(`postgres://USER:PASSWORD@localhost:5432/mzigo`). Then:

```bash
npm run db:init      # creates the database and tables
npm run seed         # optional: demo accounts and parcels
npm run dev
```

Open http://localhost:5173.

**Text messages during development appear in the terminal** (lines starting `[SMS to ...]`).
That is where you read sign-up verification codes and tracking codes. Nothing is sent to a real phone
until you set up SMS (below).

### Demo accounts (after `npm run seed`)

Password for all three: `demo-pass-123`

| Role        | Phone      |
|-------------|------------|
| Transporter | 0700000001 |
| Sender      | 0700000002 |
| Receiver    | 0700000003 |

Each browser tab keeps its own login, so you can open three tabs and play all three roles at once.

### Real transport staff accounts

Staff cannot sign themselves up, so a stranger cannot pose as a transporter.

```bash
npm run create-transporter -- "Company name" "Staff name" 0712345678 "a-strong-password"
```

Run it again with the same company name to add more clerks (for example at the destination office).

## How a parcel moves

| Step | Who | Parcel status | Who gets a text |
|------|-----|---------------|-----------------|
| Book online (optional) | Sender | Booked | Sender (with code) |
| Receive at counter, or record a walk-in | Transporter | At the office | Sender, and receiver (with code) |
| Add a trip and load the parcel | Transporter | Loaded | Nobody |
| Mark as left | Transporter | On the road | Both, with expected arrival |
| Report a delay | Transporter | On the road, delayed | Both, with reason and new time |
| Expected time passes unreported | System, checks every minute | Running late | Both, once |
| Mark as arrived | Transporter | Ready for collection | Both |
| Enter the receiver's code and name | Transporter | Collected | Sender |

## Who can see the tracking code

Each parcel has two numbers:

- **Parcel number** (`#00042`): written on the parcel and used by staff.
- **Tracking code** (`MZ-XXXX-XXXX`): random, shown only to the sender and receiver.

The transporter's screens and the downloaded register never contain the tracking code. The clerk types in
the code the receiver gives them, and the system says whether it matches. Five wrong tries lock that
parcel for 15 minutes. Customers are stopped from pasting the code into messages.

Anyone who holds a code can check progress on the front page without logging in. That page shows no
names or phone numbers.

A person's account shows parcels recorded against their phone number, which is why sign-up requires a
code sent to that phone.

The database itself does store the codes, so limit who can access the database and server logs.

## Send real text messages

1. Create an account at Africa's Talking and get an API key.
2. In `.env` set `SMS_PROVIDER=africastalking`, `AT_USERNAME` and `AT_API_KEY`.
   Start with username `sandbox` and a sandbox key.
3. Restart the server.

This connection has **not** been tested against a real Africa's Talking account. Check their current
documentation and try the sandbox first. Results are recorded in the `sms_log` table (`status`, `error`).

## Test

```bash
npm test
```

Uses a separate `mzigo_test` database, which is wiped on each run.

## Put it online

```bash
npm run build
npm start            # one server for both the pages and the API, on PORT
```

Before real use:

- Host it behind HTTPS and set `TRUST_PROXY=1` if there is a reverse proxy.
- Use real SMS. In console mode, codes are written to the server log.
- Start with an empty database (do not run `seed`).
- Back up the database daily.
- You will be holding names and phone numbers, so check your duties under Kenya's Data Protection Act, 2019.

## Not included yet

- Password reset
- Live GPS tracking (the progress line shows confirmed stages, and arrival time is what staff enter)
- M-Pesa payment (staff only mark a fee as paid)
- Automatic retry of failed texts
- Offline use
- Screens for managing companies and staff

## Where the code is

```
server/src/schema.sql          database tables
server/src/domain.js           delay rules, code visibility, text messages
server/src/routes/             auth, customer, transporter, messages, public tracking
server/src/jobs.js             late-vehicle check
client/src/pages/              one file per page
client/src/components/         parcel progress line, chat, history
```

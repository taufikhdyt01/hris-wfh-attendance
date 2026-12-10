# HRIS: Attendance & Employee Monitoring

[![CI](https://github.com/taufikhdyt01/hris-wfh-attendance/actions/workflows/ci.yml/badge.svg)](https://github.com/taufikhdyt01/hris-wfh-attendance/actions/workflows/ci.yml)

Fullstack technical test. A small Human Resource Information System where employees record their work-from-home attendance (clock in with a photo, take breaks, clock out, request leave) and HR admins manage employees, working hours and holidays, review requests and monitor attendance (view only).

| Layer    | Stack                                                                               |
| -------- | ----------------------------------------------------------------------------------- |
| Backend  | NestJS 11 microservices (TCP transport), TypeScript, TypeORM, MySQL 8, JWT, Swagger |
| Frontend | React 19, Vite, TypeScript, Ant Design 6, TanStack Query, React Router              |
| Quality  | Jest unit, e2e and MySQL integration tests, ESLint/oxlint, GitHub Actions CI        |
| Delivery | Docker Compose (MySQL, 4 Nest services, nginx serving the SPA)                      |

![Employee calendar](docs/screenshots/03-my-attendance-calendar.png)

## Features

**Employee**

- **Dashboard** with a time clock: clock in with a webcam photo (or an upload when there is no camera), **take a break / end break**, clock out with a second photo. Break time and net work time update live.
- Date and time always come from the **server clock** in `APP_TIMEZONE` (default `Asia/Jakarta`), so they cannot be changed from the browser. The frontend shows times in the same zone (`VITE_APP_TIMEZONE`, default `Asia/Jakarta`; keep the two equal), whatever time zone the browser is in. The browser **location** is captured as extra proof when the employee allows it (optional).
- **Late** flag when clocking in after the work start time plus tolerance, only on working days.
- **My Attendance**: a monthly **calendar** with clock-in and clock-out times that marks present, late, absent, missing clock-out, leave, holidays and days off. A day opens its details (times, every break, totals, photos, notes, location on a map). A list view with a date filter is also available.
- Monthly summary: days present, late, on leave and absent, total work time and average clock-in time.
- **My Requests**: leave requests (annual, sick, permission) and **clock-out corrections** for days the employee forgot to clock out, with their status and HR's note. Pending requests can be cancelled.
- **My profile** with self-service password change.

**Everyone**

- **English and Indonesian** UI (switch in the header or on the login page): all text, dates, Ant Design components and API error messages. The two dictionaries live in `frontend/src/i18n` and are type-checked against each other, so a missing translation fails the build.
- **Light and dark mode**, following the system setting until the user picks one. Both choices are remembered.

**Admin HRD**

- **Dashboard**: active employees, clocked in, on break, late, not clocked in, on leave, requests waiting for review and a 7-day attendance trend.
- **Employees**: search, filter, add, edit (including password reset, role and active status) and delete. Deletes are soft, so attendance history keeps the employee's name.
- **Attendance Report** (view only): all employees with filters and **CSV export**, or one employee's attendance calendar.
- **Approvals**: approve or reject leave requests and clock-out corrections with an optional note. An approved correction fills in the missing clock-out.
- **Work Schedule**: work start time, late tolerance, working days and **holidays**. These drive late and absence tracking without a redeploy.
- Guard rails: an admin cannot delete, deactivate or demote their own account.

## Screenshots

| Employee dashboard | Day details and correction |
| --- | --- |
| ![Employee dashboard](docs/screenshots/02-employee-dashboard.png) | ![Day details](docs/screenshots/04-day-detail.png) |
| **Admin dashboard** | **Approvals** |
| ![Admin dashboard](docs/screenshots/06-admin-dashboard.png) | ![Approvals](docs/screenshots/08-approvals.png) |
| **Attendance report** | **Work schedule and holidays** |
| ![Attendance report](docs/screenshots/07-attendance-report.png) | ![Work schedule](docs/screenshots/09-work-schedule.png) |
| **Dark mode, Indonesian: admin dashboard** | **Dark mode, Indonesian: calendar** |
| ![Dark mode in Indonesian](docs/screenshots/11-dark-mode-indonesian.png) | ![Calendar in dark mode and Indonesian](docs/screenshots/12-calendar-dark-indonesian.png) |

More in [docs/screenshots](docs/screenshots).

## Architecture

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/architecture-dark.png">
  <img alt="Architecture: React SPA served by nginx, NestJS API gateway calling auth, employee and attendance microservices over TCP, each service with its own MySQL database" src="docs/architecture.png">
</picture>

- **API Gateway** is the only HTTP entry point. It validates input (`class-validator`), authenticates and authorizes, stores and serves photos, composes data from several services (reports, dashboard, CSV) and maps microservice errors to HTTP status codes.
- Each microservice is a separate Nest application on the **TCP transport** (`@nestjs/microservices`) and **owns its own database**. Services never read each other's tables.
- **auth-service** has no database: it asks employee-service to validate credentials, and the password hash never leaves employee-service.
- Shared contracts (message patterns, DTOs, types and RPC, time and DB helpers) live in `backend/libs/common`.

## Database design

```mermaid
erDiagram
  EMPLOYEES ||..o{ ATTENDANCES : "records (logical reference)"
  EMPLOYEES ||..o{ LEAVE_REQUESTS : "requests (logical reference)"
  ATTENDANCES ||--o{ ATTENDANCE_BREAKS : has
  ATTENDANCES ||--o{ ATTENDANCE_CORRECTIONS : "corrected by"
  EMPLOYEES {
    int id PK
    varchar employee_code UK "e.g. EMP001"
    varchar full_name
    varchar email UK
    varchar password_hash "bcrypt"
    datetime password_changed_at "nullable, older tokens are refused"
    enum role "ADMIN or EMPLOYEE"
    varchar position
    varchar department
    varchar phone "nullable"
    tinyint is_active
    datetime created_at
    datetime updated_at
    datetime deleted_at "soft delete"
  }
  ATTENDANCES {
    int id PK
    int employee_id "refers to employees.id"
    date attendance_date "UK with employee_id"
    datetime clock_in_at
    varchar clock_in_photo
    tinyint is_late "evaluated at clock-in"
    datetime clock_out_at "nullable"
    varchar clock_out_photo "nullable"
    varchar notes "nullable"
    decimal clock_in_latitude "nullable"
    decimal clock_in_longitude "nullable"
    int clock_in_accuracy "metres, nullable"
    decimal clock_out_latitude "nullable"
    decimal clock_out_longitude "nullable"
    int clock_out_accuracy "metres, nullable"
    datetime created_at
    datetime updated_at
  }
  ATTENDANCE_BREAKS {
    int id PK
    int attendance_id FK
    datetime started_at
    datetime ended_at "nullable while on break"
  }
  LEAVE_REQUESTS {
    int id PK
    int employee_id "refers to employees.id"
    enum type "ANNUAL, SICK, PERMISSION"
    date start_date
    date end_date
    varchar reason
    enum status "PENDING, APPROVED, REJECTED, CANCELLED"
    int reviewed_by "nullable"
    datetime reviewed_at "nullable"
    varchar review_note "nullable"
    datetime created_at
    datetime updated_at
  }
  ATTENDANCE_CORRECTIONS {
    int id PK
    int attendance_id FK
    int employee_id
    datetime requested_clock_out_at
    varchar reason
    enum status "PENDING, APPROVED, REJECTED, CANCELLED"
    int reviewed_by "nullable"
    datetime reviewed_at "nullable"
    varchar review_note "nullable"
    datetime created_at
    datetime updated_at
  }
  WORK_SCHEDULE {
    tinyint id PK "single row, id = 1"
    time work_start_time
    smallint late_tolerance_minutes
    varchar work_days "e.g. 1,2,3,4,5 (Mon-Fri)"
    datetime updated_at
  }
  HOLIDAYS {
    int id PK
    date date UK
    varchar name
  }
```

- `employees` lives in `employee_db`; everything else lives in `attendance_db`. References that cross databases (`employee_id`, `reviewed_by`) are logical, without a physical foreign key. Inside `attendance_db`, breaks and corrections have real FKs with `ON DELETE CASCADE`.
- `UNIQUE (employee_id, attendance_date)` guarantees one attendance per employee per day, even under concurrent requests. Break start/end, clock-out and request reviews lock the affected row (`SELECT ... FOR UPDATE`), so double clicks or two reviewers cannot open two breaks, clock out twice or decide a request twice.
- `is_late` is stored at clock-in, so changing the schedule later does not rewrite history.
- **Absent** is derived, not stored: a past working day (per `work_schedule`, excluding holidays and approved leave) after the employee joined, with no attendance.
- All timestamps are written by the application in UTC, independent of the MySQL server time zone.
- The schema is built only by TypeORM **migrations** (`apps/*/src/migrations`), which run when each service starts (`synchronize` is off). Later changes are new migrations, not edits.

## Security

- Passwords hashed with bcrypt; the hash never leaves employee-service.
- JWT (8 h). On every request the gateway also checks that the account is still **active** and uses its **current role**, so deactivating, deleting or demoting someone takes effect within 30 seconds instead of when the token expires.
- **Login rate limit**: 5 attempts per minute per client IP (`LOGIN_RATE_LIMIT`).
- `helmet` security headers, strict input validation (unknown fields rejected) and CORS limited to the frontend origin.
- Photos are **not public**: they are served by an authenticated endpoint, and employees can only open their own. Uploads accept JPG, PNG or WEBP up to 2 MB, get random names, and are deleted again when a request is rejected.
- CSV export neutralizes cells that start with `=`, `+`, `-` or `@` so spreadsheets do not run them as formulas.

## Getting started

### Option A: Docker

```bash
cp .env.example .env        # then set JWT_SECRET, DB_PASSWORD and the SEED_* passwords
docker compose up --build
```

Then open **http://localhost:8080** (Swagger: http://localhost:3000/docs). This starts MySQL, the four Nest services and nginx with the built frontend. If a port is taken, change it with `MYSQL_PORT`, `GATEWAY_PORT` or `WEB_PORT` in `.env`. The services connect to MySQL as a limited user (`hris`), and MySQL is only published on `127.0.0.1`. If you started the stack before this user existed, recreate the database volume once with `docker compose down -v`.

### Option B: Run locally

Prerequisites: Node.js 20.12 or newer (developed on Node 24) and MySQL 8.

1. **Database.** Run `docker/init.sql` once on your MySQL (`mysql -u root -p < docker/init.sql`), or start only the database container with `docker compose up -d mysql` (user `root`, password `root`).
2. **Backend**

   ```bash
   cd backend
   cp .env.example .env        # set DB_*, JWT_SECRET and the SEED_* passwords
   npm install
   npm run dev                 # gateway + auth + employee + attendance in watch mode
   ```

   API: http://localhost:3000/api. Swagger: http://localhost:3000/docs

3. **Frontend**

   ```bash
   cd frontend
   npm install
   npm run dev                 # http://localhost:5173, proxies /api to the gateway
   ```

On first start, when the `employees` table is empty, employee-service creates the accounts defined by the `SEED_*` variables.

### Demo accounts

Created on first start with the passwords you put in `.env` (`backend/.env` locally, the root `.env` for Docker). No password is stored in the repository.

| Role      | Email              | Password                 |
| --------- | ------------------ | ------------------------ |
| Admin HRD | `admin@dexa.local` | `SEED_ADMIN_PASSWORD`    |
| Employee  | `budi@dexa.local`  | `SEED_EMPLOYEE_PASSWORD` |

## Tests

| Command (in `backend`) | What it covers |
| --- | --- |
| `npm test` | Unit tests (time zone, late rule, durations, CSV escaping) and **gateway e2e tests** that drive the real HTTP pipeline with fake microservices: auth, deactivated accounts, live roles, rate limit, validation, error mapping, 503 on outages, photo upload, ownership and cleanup, CSV export. |
| `npm run test:int` | **Integration tests against MySQL** using the real migrations: one clock-in per day under concurrent requests, a single open break under concurrent requests, clock-out closing breaks, late rules on holidays, leave overlap and review, correction validation and approval. Needs a database named `attendance_test` (created by `docker/init.sql`). |

The tests always use `attendance_test` and a temporary upload folder, never the real data. CI runs lint, type-check, both test suites (with a MySQL service), the builds and the Docker image builds on every push.

## API overview

All routes are under `/api` and need `Authorization: Bearer <token>` except login. Request and response schemas are in Swagger at `/docs`.

| Method | Path | Role | Description |
| --- | --- | --- | --- |
| POST | `/auth/login` | - | Returns `accessToken` and the profile (rate limited) |
| GET | `/auth/me` | any | Current profile |
| PATCH | `/auth/me/password` | any | Change own password |
| POST | `/attendance/clock-in` | any | `multipart/form-data`: `photo`, optional `notes`, `latitude`, `longitude`, `accuracy` |
| POST | `/attendance/breaks/start` | any | Start a break |
| POST | `/attendance/breaks/end` | any | End the current break |
| POST | `/attendance/clock-out` | any | `multipart/form-data`: `photo`, optional location; ends an open break |
| GET | `/attendance/today` | any | Today's record of the current user, or `null` |
| GET | `/attendance/me` | any | Own history: `page`, `limit`, `dateFrom`, `dateTo` |
| GET | `/attendance/photos/:file` | owner or ADMIN | An attendance photo |
| GET | `/attendance` | ADMIN | All attendance: `employeeId`, `dateFrom`, `dateTo`, paging |
| GET | `/attendance/export` | ADMIN | Same filters as above, as CSV |
| POST | `/leave-requests` | any | Request leave (`type`, `startDate`, `endDate`, `reason`) |
| GET | `/leave-requests/me` | any | Own leave requests: `status`, `dateFrom`, `dateTo`, paging |
| PATCH | `/leave-requests/:id/cancel` | owner | Cancel a pending request |
| GET | `/leave-requests` | ADMIN | All leave requests, with employee data |
| PATCH | `/leave-requests/:id/review` | ADMIN | `status`: `APPROVED` or `REJECTED`, optional `note` |
| POST | `/attendance-corrections` | any | Ask to fill a missing clock-out (`attendanceId`, `clockOutAt`, `reason`) |
| GET | `/attendance-corrections/me` | any | Own correction requests |
| PATCH | `/attendance-corrections/:id/cancel` | owner | Cancel a pending correction |
| GET | `/attendance-corrections` | ADMIN | All correction requests |
| PATCH | `/attendance-corrections/:id/review` | ADMIN | Approve (writes the clock-out) or reject |
| GET | `/dashboard/admin` | ADMIN | Today's overview, pending requests, 7-day trend |
| GET | `/work-schedule` | any | Work start time, late tolerance, working days |
| PUT | `/work-schedule` | ADMIN | Update the work schedule |
| GET | `/work-schedule/holidays` | any | Holidays: `dateFrom`, `dateTo` |
| POST, PATCH, DELETE | `/work-schedule/holidays[/:id]` | ADMIN | Manage holidays |
| GET, POST | `/employees` | ADMIN | List (`search`, `role`, paging) and create |
| GET, PATCH, DELETE | `/employees/:id` | ADMIN | Detail, update, soft delete |

## Project structure

```
backend/
  apps/
    gateway/      HTTP API, auth guards, uploads, dashboard, requests, CSV, Swagger (+ e2e tests)
    auth/         login and JWT signing
    employee/     employee entity, migration, CRUD, seed
    attendance/   attendance, breaks, schedule, holidays, leave, corrections (+ integration tests)
  libs/common/    message patterns, DTOs, shared types, RPC, time and DB helpers
  test/           Jest setup and integration test config
frontend/
  src/
    api/          typed API client and shared queries
    auth/         auth context and protected routes
    components/   custom components (TimeClockCard, CameraCapture, AttendanceCalendar, ...)
    layouts/      app shell and navigation
    pages/        Dashboard, My Attendance, My Requests, Profile, Employees, Report, Approvals, Work Schedule
docker/           MySQL init script
docs/screenshots/ README screenshots
.github/workflows CI pipeline
```

## Scripts

| Location | Command | What it does |
| --- | --- | --- |
| backend | `npm run dev` | All four services in watch mode |
| backend | `npm run build` / `npm start` | Build all services / run the built services |
| backend | `npm test` / `npm run test:int` | Unit + e2e tests / MySQL integration tests |
| backend | `npm run lint` | ESLint |
| frontend | `npm run dev` | Vite dev server on port 5173 |
| frontend | `npm run build` | Type-check and production build |
| frontend | `npm run lint` | oxlint |

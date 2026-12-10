import '@app/common/env';
import { EmployeeView, PATTERNS, Role, SERVICES } from '@app/common';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defer, Observable } from 'rxjs';
import request from 'supertest';
import type { App } from 'supertest/types';
import { GatewayModule } from '../src/gateway.module';
import { UPLOAD_DIR } from '../src/photo-upload';
import { configureGateway } from '../src/setup';

// Test passwords are built at run time, so no password-like string is stored in the repository.
const randomText = () => randomBytes(6).toString('hex');
/** Meets the rule: upper and lower case letters, a number and a symbol. */
const strongPassword = () => `Aa1!${randomText()}`;
/** Breaks the rule in one way only. */
const lowercaseOnly = () => `a${randomText().replace(/[^a-z]/g, 'b')}1`;
const noSymbol = () => `Aa1${randomText()}`;

type Handler = (data: unknown) => unknown;
type Payload = Record<string, unknown>;

/** What a microservice error looks like once it reaches the gateway: an object with statusCode and message. */
class RemoteError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

const connectionRefused = () =>
  Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });

/** Stand-in for a microservice: answers message patterns with plain functions and records every call. */
class FakeService {
  readonly calls: { pattern: string; data: unknown }[] = [];
  private readonly handlers = new Map<string, Handler>();

  on<D = Payload>(pattern: string, handler: (data: D) => unknown) {
    this.handlers.set(pattern, handler);
    return this;
  }

  send(pattern: string, data: unknown): Observable<unknown> {
    this.calls.push({ pattern, data });
    const handler = this.handlers.get(pattern);
    // A throwing handler behaves like a failing microservice (RpcException payload or socket error).
    return defer(() =>
      handler
        ? Promise.resolve().then(() => handler(data))
        : Promise.reject(new Error(`No fake handler for ${pattern}`)),
    );
  }

  lastCall(pattern: string): Payload | undefined {
    return this.calls.filter((c) => c.pattern === pattern).at(-1)?.data as
      Payload | undefined;
  }
}

const employee = (id: number, role: Role, isActive = true): EmployeeView => ({
  id,
  employeeCode: `EMP${id}`,
  fullName: `Person ${id}`,
  email: `p${id}@test.local`,
  role,
  position: 'Engineer',
  department: 'IT',
  phone: null,
  isActive,
  passwordChangedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

// Accounts as the employee service currently knows them; ids 3 and 4 differ from their tokens on purpose.
const ACCOUNTS: Record<number, EmployeeView> = {
  1: employee(1, Role.ADMIN),
  2: employee(2, Role.EMPLOYEE),
  3: employee(3, Role.EMPLOYEE, false),
  4: employee(4, Role.EMPLOYEE),
  // Changed the password after every token the tests sign.
  5: {
    ...employee(5, Role.EMPLOYEE),
    passwordChangedAt: '2999-01-01T00:00:00.000Z',
  },
};

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

describe('API gateway (e2e, fake microservices)', () => {
  let app: INestApplication;
  let auth: FakeService;
  let employees: FakeService;
  let attendance: FakeService;
  let token: (id: number, role: Role) => string;

  const http = () => request(app.getHttpServer() as App);

  async function createApp() {
    const auth = new FakeService().on<{ email: string }>(
      PATTERNS.AUTH_LOGIN,
      ({ email }) => ({
        accessToken: 'issued-by-auth-service',
        user: { ...ACCOUNTS[2], email },
      }),
    );
    const employees = new FakeService()
      .on<number>(PATTERNS.EMPLOYEE_FIND_ONE, (id) => {
        if (!ACCOUNTS[id]) throw new RemoteError(404, 'Employee not found');
        return ACCOUNTS[id];
      })
      .on<{ page: number; limit: number }>(PATTERNS.EMPLOYEE_FIND_ALL, (q) => ({
        data: [],
        total: 0,
        page: q.page,
        limit: q.limit,
      }))
      .on(PATTERNS.EMPLOYEE_FIELD_OPTIONS, () => ({
        positions: ['Software Engineer'],
        departments: ['Information Technology'],
      }))
      .on<{ id: number }>(PATTERNS.EMPLOYEE_CHANGE_PASSWORD, ({ id }) => ({
        id,
      }))
      .on<number[]>(PATTERNS.EMPLOYEE_FIND_BY_IDS, (ids) =>
        ids.map((id) => ACCOUNTS[id]),
      )
      .on(PATTERNS.EMPLOYEE_CREATE, () => {
        throw new RemoteError(409, 'email is already used by another employee');
      });
    const attendance = new FakeService()
      .on<Payload>(PATTERNS.ATTENDANCE_CLOCK_IN, (p) => ({ id: 1, ...p }))
      .on(PATTERNS.ATTENDANCE_TODAY, () => {
        throw connectionRefused();
      })
      .on(PATTERNS.ATTENDANCE_FIND_ALL, () => ({
        data: [
          {
            id: 7,
            employeeId: 2,
            attendanceDate: '2026-12-01',
            clockInAt: '2026-12-01T02:00:00.000Z',
            clockOutAt: '2026-12-01T10:00:00.000Z',
            isLate: false,
            breakMinutes: 60,
            workMinutes: 420,
            notes: '=HYPERLINK("http://evil")',
            breaks: [],
          },
        ],
        total: 1,
        page: 1,
        limit: 5000,
      }))
      .on<Payload>(PATTERNS.LEAVE_REVIEW, (p) => ({
        id: p.id,
        status: p.status,
      }));

    const moduleRef = await Test.createTestingModule({
      imports: [GatewayModule],
    })
      .overrideProvider(SERVICES.AUTH)
      .useValue(auth)
      .overrideProvider(SERVICES.EMPLOYEE)
      .useValue(employees)
      .overrideProvider(SERVICES.ATTENDANCE)
      .useValue(attendance)
      .compile();
    const instance = moduleRef.createNestApplication<NestExpressApplication>({
      logger: false,
    });
    configureGateway(instance);
    await instance.init();
    return { instance, auth, employees, attendance };
  }

  beforeAll(async () => {
    ({ instance: app, auth, employees, attendance } = await createApp());
    const jwt = app.get(JwtService);
    token = (id, role) =>
      jwt.sign({
        sub: id,
        email: `p${id}@test.local`,
        role,
        name: `Person ${id}`,
      });
  });

  afterAll(() => app.close());

  const as = (id: number, role: Role) => ({
    Authorization: `Bearer ${token(id, role)}`,
  });
  const admin = () => as(1, Role.ADMIN);
  const staff = () => as(2, Role.EMPLOYEE);

  describe('authentication', () => {
    it('validates the login body before calling the auth service', async () => {
      const res = await http()
        .post('/api/auth/login')
        .send({ email: 'not-an-email' });
      expect(res.status).toBe(400);
      expect(auth.calls).toHaveLength(0);
    });

    it('returns the token issued by the auth service', async () => {
      const res = await http()
        .post('/api/auth/login')
        .send({ email: 'a@b.co', password: 'x' });
      expect(res.status).toBe(200);
      expect((res.body as { accessToken: string }).accessToken).toBe(
        'issued-by-auth-service',
      );
    });

    it('rejects requests without a valid bearer token', async () => {
      expect((await http().get('/api/employees')).status).toBe(401);
      expect(
        (
          await http()
            .get('/api/employees')
            .set('Authorization', 'Bearer forged')
        ).status,
      ).toBe(401);
    });

    it('rejects a valid token once the account has been deactivated', async () => {
      const res = await http().get('/api/auth/me').set(as(3, Role.EMPLOYEE));
      expect(res.status).toBe(401);
      expect((res.body as { message: string }).message).toBe(
        'Your account is no longer active',
      );
    });

    it('rejects a token issued before the password was changed', async () => {
      const res = await http().get('/api/auth/me').set(as(5, Role.EMPLOYEE));
      expect(res.status).toBe(401);
      expect((res.body as { message: string }).message).toBe(
        'Your password was changed, please sign in again',
      );
    });

    it('returns a fresh token for the session that changed the password', async () => {
      const res = await http()
        .patch('/api/auth/me/password')
        .set(staff())
        .send({
          currentPassword: strongPassword(),
          newPassword: strongPassword(),
        });
      expect(res.status).toBe(200);
      const { accessToken } = res.body as { accessToken: string };
      const me = await http()
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(me.status).toBe(200);
    });

    it('uses the current role, not the one inside an older token', async () => {
      const res = await http().get('/api/employees').set(as(4, Role.ADMIN));
      expect(res.status).toBe(403);
    });

    it('limits login attempts per client', async () => {
      const { instance: limited } = await createApp();
      const statuses: number[] = [];
      for (let i = 0; i < 6; i++) {
        const res = await request(limited.getHttpServer() as App)
          .post('/api/auth/login')
          .send({ email: 'a@b.co', password: 'wrong' });
        statuses.push(res.status);
      }
      await limited.close();
      expect(statuses.slice(0, 5)).not.toContain(429);
      expect(statuses[5]).toBe(429);
    });
  });

  describe('authorization and validation', () => {
    it('requires upper and lower case letters, a number and a symbol in new passwords', async () => {
      const weak = await http()
        .patch('/api/auth/me/password')
        .set(staff())
        .send({
          currentPassword: strongPassword(),
          newPassword: lowercaseOnly(),
        });
      expect(weak.status).toBe(400);
      expect(JSON.stringify(weak.body)).toContain('uppercase letter');
      const created = await http().post('/api/employees').set(admin()).send({
        employeeCode: 'EMP900',
        fullName: 'Weak Password',
        email: 'weak@test.local',
        password: noSymbol(),
        position: 'Engineer',
        department: 'IT',
      });
      expect(created.status).toBe(400);
    });

    it('suggests existing positions and departments to admins only', async () => {
      const res = await http().get('/api/employees/field-options').set(admin());
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        positions: ['Software Engineer'],
        departments: ['Information Technology'],
      });
      expect(
        (await http().get('/api/employees/field-options').set(staff())).status,
      ).toBe(403);
    });

    it('keeps employees out of admin routes', async () => {
      expect((await http().get('/api/employees').set(staff())).status).toBe(
        403,
      );
      expect(
        (
          await http()
            .patch('/api/leave-requests/1/review')
            .set(staff())
            .send({ status: 'APPROVED' })
        ).status,
      ).toBe(403);
    });

    it('converts query strings to typed values', async () => {
      const res = await http()
        .get('/api/employees?page=2&limit=5')
        .set(admin());
      expect(res.status).toBe(200);
      expect(employees.lastCall(PATTERNS.EMPLOYEE_FIND_ALL)).toEqual({
        page: 2,
        limit: 5,
      });
    });

    it('rejects unknown query parameters', async () => {
      expect(
        (await http().get('/api/employees?drop=1').set(admin())).status,
      ).toBe(400);
    });

    it('stops an admin from deleting their own account', async () => {
      const res = await http().delete('/api/employees/1').set(admin());
      expect(res.status).toBe(400);
    });

    it('passes the reviewer id from the token, never from the body', async () => {
      await http()
        .patch('/api/leave-requests/9/review')
        .set(admin())
        .send({ status: 'APPROVED', note: 'ok' });
      expect(attendance.lastCall(PATTERNS.LEAVE_REVIEW)).toEqual({
        id: 9,
        status: 'APPROVED',
        note: 'ok',
        reviewerId: 1,
      });
    });
  });

  describe('microservice errors', () => {
    it('keeps the status code raised by a microservice', async () => {
      const res = await http().post('/api/employees').set(admin()).send({
        employeeCode: 'EMP009',
        fullName: 'Dup',
        email: 'dup@test.local',
        password: strongPassword(),
        position: 'QA',
        department: 'IT',
      });
      expect(res.status).toBe(409);
      expect(res.body).toEqual({
        statusCode: 409,
        message: 'email is already used by another employee',
      });
    });

    it('answers 503 when a microservice is down', async () => {
      const res = await http().get('/api/attendance/today').set(staff());
      expect(res.status).toBe(503);
    });
  });

  describe('clock-in photo upload', () => {
    const files = () => readdirSync(UPLOAD_DIR);

    it('requires an image', async () => {
      expect(
        (
          await http()
            .post('/api/attendance/clock-in')
            .set(staff())
            .field('notes', 'hi')
        ).status,
      ).toBe(400);
      const text = await http()
        .post('/api/attendance/clock-in')
        .set(staff())
        .attach('photo', Buffer.from('hello'), {
          filename: 'a.txt',
          contentType: 'text/plain',
        });
      expect(text.status).toBe(400);
    });

    it('stores the photo under the owner id and forwards typed location fields', async () => {
      const res = await http()
        .post('/api/attendance/clock-in')
        .set(staff())
        .field('latitude', '-6.2')
        .field('longitude', '106.816666')
        .field('accuracy', '12')
        .attach('photo', PNG, { filename: 'me.png', contentType: 'image/png' });
      expect(res.status).toBe(201);
      const sent = attendance.lastCall(PATTERNS.ATTENDANCE_CLOCK_IN);
      expect(sent).toMatchObject({
        employeeId: 2,
        latitude: -6.2,
        longitude: 106.816666,
        accuracy: 12,
      });
      expect(sent?.photo).toMatch(/^2-[0-9a-f-]{36}\.png$/);
      expect(files()).toContain(sent?.photo);
    });

    it('rejects half a location and does not keep the uploaded photo', async () => {
      const before = files().length;
      const res = await http()
        .post('/api/attendance/clock-in')
        .set(staff())
        .field('latitude', '-6.2')
        .attach('photo', PNG, { filename: 'me.png', contentType: 'image/png' });
      expect(res.status).toBe(400);
      expect(files()).toHaveLength(before);
    });

    it('deletes the stored photo when the attendance service rejects the clock-in', async () => {
      attendance.on(PATTERNS.ATTENDANCE_CLOCK_IN, () => {
        throw new RemoteError(409, 'You have already clocked in today');
      });
      const before = files().length;
      const res = await http()
        .post('/api/attendance/clock-in')
        .set(staff())
        .attach('photo', PNG, { filename: 'me.png', contentType: 'image/png' });
      expect(res.status).toBe(409);
      expect(files()).toHaveLength(before);
    });

    it('keeps the photo when the outcome is unknown, since the record may be saved', async () => {
      attendance.on(PATTERNS.ATTENDANCE_CLOCK_IN, () => {
        throw new Error('socket hang up');
      });
      const before = files().length;
      const res = await http()
        .post('/api/attendance/clock-in')
        .set(staff())
        .attach('photo', PNG, { filename: 'me.png', contentType: 'image/png' });
      expect(res.status).toBe(500);
      expect(files()).toHaveLength(before + 1);
    });

    it('deletes the photo when the service reports an unexpected failure', async () => {
      // What Nest sends back for an exception the microservice did not map itself.
      attendance.on(PATTERNS.ATTENDANCE_CLOCK_IN, () => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- the wire format is a plain object, not an Error
        throw { status: 'error', message: 'Internal server error' };
      });
      const before = files().length;
      const res = await http()
        .post('/api/attendance/clock-in')
        .set(staff())
        .attach('photo', PNG, { filename: 'me.png', contentType: 'image/png' });
      expect(res.status).toBe(500);
      expect(files()).toHaveLength(before);
    });
  });

  describe('photo access', () => {
    const own = '2-0f8fad5b-d9cb-469f-a165-70867728950e.png';
    beforeAll(() => writeFileSync(join(UPLOAD_DIR, own), PNG));

    it('lets owners and admins open a photo, nobody else', async () => {
      expect(
        (await http().get(`/api/attendance/photos/${own}`).set(staff())).status,
      ).toBe(200);
      expect(
        (await http().get(`/api/attendance/photos/${own}`).set(admin())).status,
      ).toBe(200);
      expect(
        (
          await http()
            .get(`/api/attendance/photos/${own}`)
            .set(as(4, Role.EMPLOYEE))
        ).status,
      ).toBe(403);
      expect((await http().get(`/api/attendance/photos/${own}`)).status).toBe(
        401,
      );
    });

    it('refuses names that are not upload names', async () => {
      expect(
        (await http().get('/api/attendance/photos/..%2F.env').set(admin()))
          .status,
      ).toBe(404);
    });

    it('is not served from a public static folder', async () => {
      expect((await http().get(`/uploads/${own}`)).status).toBe(404);
    });
  });

  it('exports a CSV with spreadsheet formulas neutralised', async () => {
    const res = await http()
      .get('/api/attendance/export?dateFrom=2026-12-01&dateTo=2026-12-31')
      .set(admin());
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain(
      'attendance-report-2026-12-01_to_2026-12-31.csv',
    );
    expect(res.text.charCodeAt(0)).toBe(0xfeff);
    const [header, row] = res.text.slice(1).split('\r\n');
    expect(header).toContain('"Employee Name"');
    expect(row).toContain('"Person 2"');
    expect(row).toContain(`"'=HYPERLINK(""http://evil"")"`);
  });

  it('refuses an export larger than the row limit instead of truncating it', async () => {
    attendance.on(PATTERNS.ATTENDANCE_FIND_ALL, () => ({
      data: [],
      total: 5001,
      page: 1,
      limit: 5000,
    }));
    const res = await http().get('/api/attendance/export').set(admin());
    expect(res.status).toBe(400);
    expect((res.body as { message: string }).message).toContain(
      'limited to 5000 rows',
    );
  });
});

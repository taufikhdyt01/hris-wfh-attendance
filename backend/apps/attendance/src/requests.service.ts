import {
  calendarDate,
  CorrectionView,
  CreateCorrectionDto,
  CreateLeaveDto,
  LeaveRequestView,
  ListRequestsQueryDto,
  Paginated,
  RequestStatus,
  ReviewRequestDto,
  rpcError,
  shiftDate,
} from '@app/common';
import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  EntityManager,
  EntityTarget,
  FindOptionsWhere,
  In,
  IsNull,
  LessThanOrEqual,
  MoreThanOrEqual,
  Repository,
} from 'typeorm';
import { Attendance, AttendanceBreak } from './attendance.entity';
import {
  AttendanceCorrection,
  LeaveRequest,
  ReviewableRequest,
} from './request.entity';

const MAX_LEAVE_DAYS = 31;
const DAY_MS = 24 * 60 * 60 * 1000;
const OPEN = [RequestStatus.PENDING, RequestStatus.APPROVED];

export type CreateLeavePayload = CreateLeaveDto & { employeeId: number };
export type CreateCorrectionPayload = CreateCorrectionDto & {
  employeeId: number;
};
export type ReviewPayload = ReviewRequestDto & {
  id: number;
  reviewerId: number;
};
export type CancelPayload = { id: number; employeeId: number };

const toCorrectionView = ({
  attendance,
  ...c
}: AttendanceCorrection): CorrectionView => ({
  ...c,
  attendanceDate: attendance!.attendanceDate,
  clockInAt: attendance!.clockInAt,
});

/** Leave requests and forgotten clock-out corrections; employees submit, admin HRD reviews. */
@Injectable()
export class RequestsService {
  constructor(
    @InjectRepository(LeaveRequest)
    private readonly leaves: Repository<LeaveRequest>,
    @InjectRepository(AttendanceCorrection)
    private readonly corrections: Repository<AttendanceCorrection>,
    @InjectRepository(Attendance)
    private readonly attendances: Repository<Attendance>,
  ) {}

  async createLeave({
    employeeId,
    type,
    startDate,
    endDate,
    reason,
  }: CreateLeavePayload): Promise<LeaveRequestView> {
    if (endDate < startDate) {
      throw rpcError(
        HttpStatus.BAD_REQUEST,
        'endDate must not be before startDate',
      );
    }
    if (shiftDate(startDate, MAX_LEAVE_DAYS - 1) < endDate) {
      throw rpcError(
        HttpStatus.BAD_REQUEST,
        `A leave request can cover at most ${MAX_LEAVE_DAYS} days`,
      );
    }
    // Locked per employee so a double submit cannot store two overlapping leaves.
    return this.withLock(`hris:leave:${employeeId}`, async (m) => {
      const overlaps = await m.existsBy(LeaveRequest, {
        employeeId,
        status: In(OPEN),
        startDate: LessThanOrEqual(endDate),
        endDate: MoreThanOrEqual(startDate),
      });
      if (overlaps) {
        throw rpcError(
          HttpStatus.CONFLICT,
          'You already have a pending or approved leave on some of these dates',
        );
      }
      return m.save(
        m.create(LeaveRequest, {
          employeeId,
          type,
          startDate,
          endDate,
          reason: reason.trim(),
        }),
      );
    });
  }

  async findLeaves({
    page,
    limit,
    status,
    employeeId,
    dateFrom,
    dateTo,
  }: ListRequestsQueryDto): Promise<Paginated<LeaveRequestView>> {
    const where: FindOptionsWhere<LeaveRequest> = {};
    if (status) where.status = status;
    if (employeeId) where.employeeId = employeeId;
    if (dateTo) where.startDate = LessThanOrEqual(dateTo);
    if (dateFrom) where.endDate = MoreThanOrEqual(dateFrom);
    const [data, total] = await this.leaves.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { data, total, page, limit };
  }

  cancelLeave({ id, employeeId }: CancelPayload): Promise<LeaveRequestView> {
    return this.cancel(LeaveRequest, id, employeeId);
  }

  reviewLeave(payload: ReviewPayload): Promise<LeaveRequestView> {
    return this.review(LeaveRequest, payload);
  }

  async createCorrection({
    employeeId,
    attendanceId,
    clockOutAt,
    reason,
  }: CreateCorrectionPayload): Promise<CorrectionView> {
    const attendance = await this.attendances.findOneBy({
      id: attendanceId,
      employeeId,
    });
    if (!attendance)
      throw rpcError(HttpStatus.NOT_FOUND, 'Attendance not found');
    assertCorrectable(attendance, new Date(clockOutAt));
    const saved = await this.withLock(
      `hris:correction:${attendanceId}`,
      async (m) => {
        const pending = await m.existsBy(AttendanceCorrection, {
          attendanceId,
          status: RequestStatus.PENDING,
        });
        if (pending) {
          throw rpcError(
            HttpStatus.CONFLICT,
            'A correction for this day is already waiting for review',
          );
        }
        return m.save(
          m.create(AttendanceCorrection, {
            employeeId,
            attendanceId,
            requestedClockOutAt: new Date(clockOutAt),
            reason: reason.trim(),
          }),
        );
      },
    );
    saved.attendance = attendance;
    return toCorrectionView(saved);
  }

  async findCorrections({
    page,
    limit,
    status,
    employeeId,
    dateFrom,
    dateTo,
  }: ListRequestsQueryDto): Promise<Paginated<CorrectionView>> {
    const where: FindOptionsWhere<AttendanceCorrection> = {};
    if (status) where.status = status;
    if (employeeId) where.employeeId = employeeId;
    if (dateFrom || dateTo) {
      where.attendance = {
        attendanceDate: Between(
          dateFrom ?? '1970-01-01',
          dateTo ?? '9999-12-31',
        ),
      };
    }
    const [rows, total] = await this.corrections.findAndCount({
      where,
      relations: { attendance: true },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { data: rows.map(toCorrectionView), total, page, limit };
  }

  async cancelCorrection(payload: CancelPayload): Promise<CorrectionView> {
    await this.cancel(AttendanceCorrection, payload.id, payload.employeeId);
    return this.correctionView(payload.id);
  }

  /** Approving writes the requested clock-out to the attendance and closes a break left open. */
  async reviewCorrection(payload: ReviewPayload): Promise<CorrectionView> {
    await this.review(AttendanceCorrection, payload, async (m, correction) => {
      const attendance = await m.findOne(Attendance, {
        where: { id: correction.attendanceId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!attendance)
        throw rpcError(HttpStatus.NOT_FOUND, 'Attendance not found');
      assertCorrectable(attendance, correction.requestedClockOutAt);
      const at = correction.requestedClockOutAt;
      await m.update(
        AttendanceBreak,
        { attendanceId: attendance.id, endedAt: IsNull() },
        { endedAt: at },
      );
      await m.update(Attendance, attendance.id, {
        clockOutAt: at,
        updatedAt: new Date(),
      });
    });
    return this.correctionView(payload.id);
  }

  private async correctionView(id: number): Promise<CorrectionView> {
    return toCorrectionView(
      await this.corrections.findOneOrFail({
        where: { id },
        relations: { attendance: true },
      }),
    );
  }

  /**
   * Runs `fn` while holding a MySQL named lock, so a check-then-insert for the same key cannot interleave.
   * Statements autocommit on the locked connection, so the insert is visible before the lock is released.
   */
  private async withLock<T>(
    key: string,
    fn: (m: EntityManager) => Promise<T>,
  ): Promise<T> {
    const runner = this.leaves.manager.connection.createQueryRunner();
    await runner.connect();
    try {
      const [{ locked }] = (await runner.query(
        // Shorter than the gateway's RPC timeout, so a busy lock fails before the caller gives up.
        'SELECT GET_LOCK(?, 3) AS locked',
        [key],
      )) as { locked: number | null }[];
      if (Number(locked) !== 1) {
        throw rpcError(
          HttpStatus.SERVICE_UNAVAILABLE,
          'The server is busy, please try again',
        );
      }
      try {
        return await fn(runner.manager);
      } finally {
        await runner.query('SELECT RELEASE_LOCK(?)', [key]);
      }
    } finally {
      await runner.release();
    }
  }

  private async cancel<T extends ReviewableRequest>(
    entity: EntityTarget<T>,
    id: number,
    employeeId: number,
  ): Promise<T> {
    const repo = this.leaves.manager.getRepository(entity);
    const request = await repo.findOneBy({
      id,
      employeeId,
    } as FindOptionsWhere<T>);
    if (!request)
      throw rpcError(HttpStatus.NOT_FOUND, `Request ${id} not found`);
    if (request.status !== RequestStatus.PENDING) {
      throw rpcError(
        HttpStatus.CONFLICT,
        'Only pending requests can be cancelled',
      );
    }
    request.status = RequestStatus.CANCELLED;
    return repo.save(request);
  }

  /** Approves or rejects a pending request under a row lock, so two reviewers cannot both decide. */
  private review<T extends ReviewableRequest>(
    entity: EntityTarget<T>,
    { id, reviewerId, status, note }: ReviewPayload,
    onApprove?: (m: EntityManager, request: T) => Promise<void>,
  ): Promise<T> {
    return this.leaves.manager.transaction(async (m) => {
      const request = await m.findOne(entity, {
        where: { id } as FindOptionsWhere<T>,
        lock: { mode: 'pessimistic_write' },
      });
      if (!request)
        throw rpcError(HttpStatus.NOT_FOUND, `Request ${id} not found`);
      if (request.status !== RequestStatus.PENDING) {
        throw rpcError(
          HttpStatus.CONFLICT,
          `This request is already ${request.status.toLowerCase()}`,
        );
      }
      if (status === RequestStatus.APPROVED) await onApprove?.(m, request);
      request.status = status;
      request.reviewedBy = reviewerId;
      request.reviewedAt = new Date();
      request.reviewNote = note?.trim() || null;
      return m.save(request);
    });
  }
}

/** A correction may only fill in a missing clock-out on a past day: after clock-in, within 24 hours and not in the future. */
function assertCorrectable(attendance: Attendance, clockOutAt: Date) {
  if (attendance.clockOutAt) {
    throw rpcError(HttpStatus.CONFLICT, 'This day already has a clock-out');
  }
  if (attendance.attendanceDate >= calendarDate()) {
    throw rpcError(
      HttpStatus.BAD_REQUEST,
      'You can still clock out today from the time clock',
    );
  }
  if (+clockOutAt > Date.now()) {
    throw rpcError(HttpStatus.BAD_REQUEST, 'Clock-out cannot be in the future');
  }
  const sinceClockIn = +clockOutAt - +attendance.clockInAt;
  if (sinceClockIn <= 0 || sinceClockIn > DAY_MS) {
    throw rpcError(
      HttpStatus.BAD_REQUEST,
      'Clock-out must be after clock-in and within 24 hours of it',
    );
  }
}

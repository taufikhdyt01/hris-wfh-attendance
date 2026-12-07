import {
  AttendanceView,
  ClockInDto,
  ExportAttendanceQueryDto,
  JwtPayload,
  ListAttendanceQueryDto,
  LocationDto,
  MyAttendanceQueryDto,
  Paginated,
  PATTERNS,
  Role,
  rpcCall,
  SERVICES,
} from '@app/common';
import {
  BadRequestException,
  Body,
  ForbiddenException,
  NotFoundException,
  Param,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { attendanceCsv } from './attendance-csv';
import { withEmployees } from './employee-lookup';
import { join } from 'node:path';
import {
  PHOTO_NAME,
  photoUpload,
  RemovePhotoOnError,
  UPLOAD_DIR,
} from './photo-upload';
import { CurrentUser, Roles } from './security';

// ponytail: single CSV request capped at 5000 rows (larger ranges are refused); stream or paginate if reports grow beyond that.
const EXPORT_LIMIT = 5000;

const photoBody = (withNotes: boolean) => ({
  schema: {
    type: 'object',
    required: ['photo'],
    properties: {
      photo: {
        type: 'string',
        format: 'binary',
        description: 'JPG, PNG or WEBP, max 2 MB',
      },
      ...(withNotes && { notes: { type: 'string', maxLength: 255 } }),
      latitude: { type: 'number', description: 'Optional, from the browser' },
      longitude: { type: 'number' },
      accuracy: { type: 'number', description: 'Metres' },
    },
  },
});

@ApiTags('Attendance')
@ApiBearerAuth()
@Controller('attendance')
export class AttendanceController {
  constructor(
    @Inject(SERVICES.ATTENDANCE) private readonly attendance: ClientProxy,
    @Inject(SERVICES.EMPLOYEE) private readonly employees: ClientProxy,
  ) {}

  /** Records today's clock-in; date and time come from the server clock. */
  @Post('clock-in')
  @ApiConsumes('multipart/form-data')
  @ApiBody(photoBody(true))
  @UseInterceptors(FileInterceptor('photo', photoUpload), RemovePhotoOnError)
  clockIn(
    @CurrentUser() user: JwtPayload,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: ClockInDto,
  ) {
    return this.withPhoto(file, (photo) =>
      rpcCall<AttendanceView>(this.attendance, PATTERNS.ATTENDANCE_CLOCK_IN, {
        ...body,
        employeeId: user.sub,
        photo,
      }),
    );
  }

  /** Records today's clock-out; an open break is closed automatically. */
  @Post('clock-out')
  @ApiConsumes('multipart/form-data')
  @ApiBody(photoBody(false))
  @UseInterceptors(FileInterceptor('photo', photoUpload), RemovePhotoOnError)
  clockOut(
    @CurrentUser() user: JwtPayload,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() location: LocationDto,
  ) {
    return this.withPhoto(file, (photo) =>
      rpcCall<AttendanceView>(this.attendance, PATTERNS.ATTENDANCE_CLOCK_OUT, {
        ...location,
        employeeId: user.sub,
        photo,
      }),
    );
  }

  @Post('breaks/start')
  @HttpCode(200)
  startBreak(@CurrentUser() user: JwtPayload) {
    return rpcCall<AttendanceView>(
      this.attendance,
      PATTERNS.ATTENDANCE_BREAK_START,
      user.sub,
    );
  }

  @Post('breaks/end')
  @HttpCode(200)
  endBreak(@CurrentUser() user: JwtPayload) {
    return rpcCall<AttendanceView>(
      this.attendance,
      PATTERNS.ATTENDANCE_BREAK_END,
      user.sub,
    );
  }

  /** Today's record for the signed-in user, or null before clock-in. */
  @Get('today')
  async today(@CurrentUser() user: JwtPayload) {
    return {
      data: await rpcCall<AttendanceView | null>(
        this.attendance,
        PATTERNS.ATTENDANCE_TODAY,
        user.sub,
      ),
    };
  }

  @Get('me')
  mine(@CurrentUser() user: JwtPayload, @Query() query: MyAttendanceQueryDto) {
    return rpcCall<Paginated<AttendanceView>>(
      this.attendance,
      PATTERNS.ATTENDANCE_FIND_ALL,
      {
        ...query,
        employeeId: user.sub,
      },
    );
  }

  /** Attendance report for admin HRD (view only), joined with employee data from the employee service. */
  @Get()
  @Roles(Role.ADMIN)
  async findAll(@Query() query: ListAttendanceQueryDto) {
    const page = await rpcCall<Paginated<AttendanceView>>(
      this.attendance,
      PATTERNS.ATTENDANCE_FIND_ALL,
      query,
    );
    return { ...page, data: await withEmployees(this.employees, page.data) };
  }

  /** The report as a CSV file, using the same filters. */
  @Get('export')
  @Roles(Role.ADMIN)
  @ApiProduces('text/csv')
  async export(
    @Query() query: ExportAttendanceQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const page = await rpcCall<Paginated<AttendanceView>>(
      this.attendance,
      PATTERNS.ATTENDANCE_FIND_ALL,
      {
        ...query,
        page: 1,
        limit: EXPORT_LIMIT,
      },
    );
    if (page.total > EXPORT_LIMIT) {
      throw new BadRequestException(
        `The export is limited to ${EXPORT_LIMIT} rows; choose a shorter date range`,
      );
    }
    const rows = await withEmployees(this.employees, page.data);
    const range =
      [query.dateFrom, query.dateTo].filter(Boolean).join('_to_') || 'all';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="attendance-report-${range}.csv"`,
    );
    return attendanceCsv(rows);
  }

  /** An attendance photo; employees can open their own, admin HRD can open any. */
  @Get('photos/:file')
  @ApiProduces('image/jpeg', 'image/png', 'image/webp')
  photo(
    @CurrentUser() user: JwtPayload,
    @Param('file') file: string,
    @Res() res: Response,
  ) {
    const owner = PHOTO_NAME.exec(file)?.[1];
    if (!owner) throw new NotFoundException('Photo not found');
    if (user.role !== Role.ADMIN && Number(owner) !== user.sub) {
      throw new ForbiddenException('You can only view your own photos');
    }
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(join(UPLOAD_DIR, file), (err) => {
      if (err && !res.headersSent)
        res.status(404).json({ statusCode: 404, message: 'Photo not found' });
    });
  }

  private withPhoto<T>(
    file: Express.Multer.File | undefined,
    send: (photo: string) => Promise<T>,
  ): Promise<T> {
    if (!file) throw new BadRequestException('photo is required');
    return send(file.filename);
  }
}

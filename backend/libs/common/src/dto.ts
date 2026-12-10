import { OmitType, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { LeaveType, RequestStatus, Role } from './constants';

/** 8-64 characters with a lowercase letter, an uppercase letter, a digit and a symbol. */
export const STRONG_PASSWORD =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,64}$/;
export const STRONG_PASSWORD_MESSAGE =
  'Password must be 8-64 characters and include an uppercase letter, a lowercase letter, a number and a symbol';

export class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(1)
  password!: string;
}

export class CreateEmployeeDto {
  /** Nomor induk karyawan, e.g. EMP001 */
  @Matches(/^[A-Z0-9-]{3,20}$/, {
    message: 'employeeCode must be 3-20 uppercase letters, digits or dashes',
  })
  employeeCode!: string;

  @IsString()
  @Length(2, 100)
  fullName!: string;

  @IsEmail()
  @MaxLength(100)
  email!: string;

  @IsString()
  @Matches(STRONG_PASSWORD, { message: STRONG_PASSWORD_MESSAGE })
  password!: string;

  @IsOptional()
  @IsEnum(Role)
  role?: Role;

  @IsString()
  @Length(2, 100)
  position!: string;

  @IsString()
  @Length(2, 100)
  department!: string;

  @IsOptional()
  @Matches(/^\+?[0-9\s-]{8,20}$/, { message: 'phone must be 8-20 digits' })
  phone?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateEmployeeDto extends PartialType(CreateEmployeeDto) {}

export class PaginationQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 10;
}

export class ListEmployeesQueryDto extends PaginationQueryDto {
  /** Matches name, email or employee code */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsEnum(Role)
  role?: Role;

  /** Exact position, e.g. from the field options */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  position?: string;

  /** Exact department, e.g. from the field options */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  department?: string;
}

export class ListAttendanceQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  employeeId?: number;

  /** YYYY-MM-DD, inclusive */
  @IsOptional()
  @IsDateString({ strict: true })
  dateFrom?: string;

  /** YYYY-MM-DD, inclusive */
  @IsOptional()
  @IsDateString({ strict: true })
  dateTo?: string;
}

export class MyAttendanceQueryDto extends OmitType(ListAttendanceQueryDto, [
  'employeeId',
] as const) {}

/** Optional browser geolocation sent with clock-in and clock-out (both coordinates or none). */
export class LocationDto {
  @ValidateIf(
    (o: LocationDto) => o.latitude !== undefined || o.longitude !== undefined,
  )
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ValidateIf(
    (o: LocationDto) => o.latitude !== undefined || o.longitude !== undefined,
  )
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  /** Radius in metres reported by the browser */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100000)
  accuracy?: number;
}

export class ClockInDto extends LocationDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  notes?: string;
}

export class ExportAttendanceQueryDto extends OmitType(ListAttendanceQueryDto, [
  'page',
  'limit',
] as const) {}

export class DateRangeQueryDto extends OmitType(ExportAttendanceQueryDto, [
  'employeeId',
] as const) {}

export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  currentPassword!: string;

  @IsString()
  @Matches(STRONG_PASSWORD, { message: STRONG_PASSWORD_MESSAGE })
  newPassword!: string;
}

export class UpdateWorkScheduleDto {
  /** HH:mm, e.g. 09:00 */
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'workStartTime must be HH:mm',
  })
  workStartTime!: string;

  /** Minutes after the start time that still count as on time */
  @IsInt()
  @Min(0)
  @Max(240)
  lateToleranceMinutes!: number;

  /** 0 = Sunday ... 6 = Saturday */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  workDays!: number[];
}

export class HolidayDto {
  /** YYYY-MM-DD */
  @IsDateString({ strict: true })
  date!: string;

  @IsString()
  @Length(2, 100)
  name!: string;
}

export class UpdateHolidayDto extends PartialType(HolidayDto) {}

export class CreateLeaveDto {
  @IsEnum(LeaveType)
  type!: LeaveType;

  /** YYYY-MM-DD */
  @IsDateString({ strict: true })
  startDate!: string;

  /** YYYY-MM-DD, inclusive */
  @IsDateString({ strict: true })
  endDate!: string;

  @IsString()
  @Length(5, 500)
  reason!: string;
}

export class CreateCorrectionDto {
  @IsInt()
  attendanceId!: number;

  /** The clock-out time the employee forgot to record (ISO 8601) */
  @IsISO8601({ strict: true })
  clockOutAt!: string;

  @IsString()
  @Length(5, 500)
  reason!: string;
}

export class ReviewRequestDto {
  @IsIn([RequestStatus.APPROVED, RequestStatus.REJECTED])
  status!: RequestStatus.APPROVED | RequestStatus.REJECTED;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  note?: string;
}

export class ListRequestsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(RequestStatus)
  status?: RequestStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  employeeId?: number;

  /** Requests overlapping this range (YYYY-MM-DD, inclusive) */
  @IsOptional()
  @IsDateString({ strict: true })
  dateFrom?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  dateTo?: string;
}

export class MyRequestsQueryDto extends OmitType(ListRequestsQueryDto, [
  'employeeId',
] as const) {}

import {
  CreateEmployeeDto,
  EmployeeFieldOptions,
  EmployeeView,
  JwtPayload,
  ListEmployeesQueryDto,
  Paginated,
  PATTERNS,
  Role,
  rpcCall,
  SERVICES,
  UpdateEmployeeDto,
} from '@app/common';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from './security';

@ApiTags('Employees (admin HRD)')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('employees')
export class EmployeesController {
  constructor(
    @Inject(SERVICES.EMPLOYEE) private readonly employees: ClientProxy,
  ) {}

  @Get()
  findAll(@Query() query: ListEmployeesQueryDto) {
    return rpcCall<Paginated<EmployeeView>>(
      this.employees,
      PATTERNS.EMPLOYEE_FIND_ALL,
      query,
    );
  }

  /** Positions and departments already in use, to suggest in the employee form. Declared before `:id`. */
  @Get('field-options')
  fieldOptions() {
    return rpcCall<EmployeeFieldOptions>(
      this.employees,
      PATTERNS.EMPLOYEE_FIELD_OPTIONS,
      {},
    );
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return rpcCall<EmployeeView>(
      this.employees,
      PATTERNS.EMPLOYEE_FIND_ONE,
      id,
    );
  }

  @Post()
  create(@Body() dto: CreateEmployeeDto) {
    return rpcCall<EmployeeView>(this.employees, PATTERNS.EMPLOYEE_CREATE, dto);
  }

  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateEmployeeDto,
    @CurrentUser() user: JwtPayload,
  ) {
    if (
      id === user.sub &&
      (dto.isActive === false || (dto.role && dto.role !== Role.ADMIN))
    ) {
      throw new BadRequestException(
        'You cannot deactivate or demote your own account',
      );
    }
    return rpcCall<EmployeeView>(this.employees, PATTERNS.EMPLOYEE_UPDATE, {
      id,
      dto,
    });
  }

  @Delete(':id')
  remove(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: JwtPayload,
  ) {
    if (id === user.sub)
      throw new BadRequestException('You cannot delete your own account');
    return rpcCall<{ id: number }>(
      this.employees,
      PATTERNS.EMPLOYEE_REMOVE,
      id,
    );
  }
}

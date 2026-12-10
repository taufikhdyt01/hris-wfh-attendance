import {
  ChangePasswordDto,
  CreateEmployeeDto,
  ListEmployeesQueryDto,
  LoginDto,
  PATTERNS,
  UpdateEmployeeDto,
} from '@app/common';
import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { EmployeeService } from './employee.service';

@Controller()
export class EmployeeController {
  constructor(private readonly employees: EmployeeService) {}

  @MessagePattern(PATTERNS.EMPLOYEE_CREATE)
  create(@Payload() dto: CreateEmployeeDto) {
    return this.employees.create(dto);
  }

  @MessagePattern(PATTERNS.EMPLOYEE_FIND_ALL)
  findAll(@Payload() query: ListEmployeesQueryDto) {
    return this.employees.findAll(query);
  }

  @MessagePattern(PATTERNS.EMPLOYEE_FIELD_OPTIONS)
  fieldOptions() {
    return this.employees.fieldOptions();
  }

  @MessagePattern(PATTERNS.EMPLOYEE_FIND_ONE)
  findOne(@Payload() id: number) {
    return this.employees.findOne(id);
  }

  @MessagePattern(PATTERNS.EMPLOYEE_FIND_BY_IDS)
  findByIds(@Payload() ids: number[]) {
    return this.employees.findByIds(ids);
  }

  @MessagePattern(PATTERNS.EMPLOYEE_UPDATE)
  update(@Payload() { id, dto }: { id: number; dto: UpdateEmployeeDto }) {
    return this.employees.update(id, dto);
  }

  @MessagePattern(PATTERNS.EMPLOYEE_REMOVE)
  remove(@Payload() id: number) {
    return this.employees.remove(id);
  }

  @MessagePattern(PATTERNS.EMPLOYEE_VALIDATE_CREDENTIALS)
  validateCredentials(@Payload() { email, password }: LoginDto) {
    return this.employees.validateCredentials(email, password);
  }

  @MessagePattern(PATTERNS.EMPLOYEE_FIND_ACTIVE)
  findActive() {
    return this.employees.findActive();
  }

  @MessagePattern(PATTERNS.EMPLOYEE_CHANGE_PASSWORD)
  changePassword(
    @Payload() { id, dto }: { id: number; dto: ChangePasswordDto },
  ) {
    return this.employees.changePassword(
      id,
      dto.currentPassword,
      dto.newPassword,
    );
  }
}

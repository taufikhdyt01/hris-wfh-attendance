import {
  CreateEmployeeDto,
  EmployeeFieldOptions,
  EmployeeSummary,
  EmployeeView,
  ListEmployeesQueryDto,
  Paginated,
  Role,
  rpcError,
  UpdateEmployeeDto,
} from '@app/common';
import {
  HttpStatus,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { compare, hash } from 'bcryptjs';
import { FindOptionsWhere, In, Like, Not, Repository } from 'typeorm';
import { Employee } from './employee.entity';

const BCRYPT_ROUNDS = 10;

@Injectable()
export class EmployeeService implements OnApplicationBootstrap {
  private readonly logger = new Logger(EmployeeService.name);

  constructor(
    @InjectRepository(Employee)
    private readonly employees: Repository<Employee>,
  ) {}

  /** Creates the first accounts from SEED_* env vars when the table is empty; credentials never live in code. */
  async onApplicationBootstrap() {
    if (await this.employees.count({ withDeleted: true })) return;
    const {
      SEED_ADMIN_EMAIL,
      SEED_ADMIN_PASSWORD,
      SEED_EMPLOYEE_EMAIL,
      SEED_EMPLOYEE_PASSWORD,
    } = process.env;
    if (!SEED_ADMIN_EMAIL || !SEED_ADMIN_PASSWORD) {
      this.logger.warn(
        'No employees yet and SEED_ADMIN_EMAIL/SEED_ADMIN_PASSWORD are not set: skipping seed',
      );
      return;
    }
    await this.create({
      employeeCode: 'ADM001',
      fullName: 'Admin HRD',
      email: SEED_ADMIN_EMAIL,
      password: SEED_ADMIN_PASSWORD,
      role: Role.ADMIN,
      position: 'HR Manager',
      department: 'Human Resources',
    });
    if (SEED_EMPLOYEE_EMAIL && SEED_EMPLOYEE_PASSWORD) {
      await this.create({
        employeeCode: 'EMP001',
        fullName: 'Budi Santoso',
        email: SEED_EMPLOYEE_EMAIL,
        password: SEED_EMPLOYEE_PASSWORD,
        position: 'Software Engineer',
        department: 'Information Technology',
      });
    }
    this.logger.log(
      'Seeded initial accounts from SEED_* environment variables',
    );
  }

  async create(dto: CreateEmployeeDto): Promise<EmployeeView> {
    await this.assertUnique(dto);
    const { password, ...data } = dto;
    const saved = await this.employees.save(
      this.employees.create({
        ...data,
        passwordHash: await hash(password, BCRYPT_ROUNDS),
      }),
    );
    return this.findOne(saved.id);
  }

  async findAll({
    page,
    limit,
    search,
    role,
    position,
    department,
  }: ListEmployeesQueryDto): Promise<Paginated<EmployeeView>> {
    const base: FindOptionsWhere<Employee> = {};
    if (role) base.role = role;
    if (position) base.position = position;
    if (department) base.department = department;
    // Escape LIKE wildcards so '_' and '%' in a search match themselves.
    const text = search?.trim().replace(/[\\%_]/g, '\\$&');
    const term = text ? Like(`%${text}%`) : undefined;
    const where = term
      ? [
          { ...base, fullName: term },
          { ...base, email: term },
          { ...base, employeeCode: term },
        ]
      : base;
    const [data, total] = await this.employees.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { data, total, page, limit };
  }

  async findOne(id: number): Promise<Employee> {
    const employee = await this.employees.findOneBy({ id });
    if (!employee)
      throw rpcError(HttpStatus.NOT_FOUND, `Employee ${id} not found`);
    return employee;
  }

  /** Includes soft-deleted rows so historical attendance still shows who it belonged to. */
  findByIds(ids: number[]): Promise<EmployeeView[]> {
    if (!ids.length) return Promise.resolve([]);
    return this.employees.find({ where: { id: In(ids) }, withDeleted: true });
  }

  async update(id: number, dto: UpdateEmployeeDto): Promise<EmployeeView> {
    const employee = await this.findOne(id);
    await this.assertUnique(dto, id);
    const { password, ...data } = dto;
    this.employees.merge(employee, data);
    if (password) {
      employee.passwordHash = await hash(password, BCRYPT_ROUNDS);
      employee.passwordChangedAt = new Date();
    }
    await this.employees.save(employee);
    return this.findOne(id);
  }

  async remove(id: number): Promise<{ id: number }> {
    await this.findOne(id);
    await this.employees.softDelete(id);
    return { id };
  }

  /** Distinct positions and departments of current employees, sorted, for form suggestions. */
  async fieldOptions(): Promise<EmployeeFieldOptions> {
    const distinct = async (column: 'position' | 'department') =>
      (
        await this.employees
          .createQueryBuilder('e')
          .select(`DISTINCT e.${column}`, 'value')
          .orderBy('value')
          .getRawMany<{ value: string }>()
      ).map((r) => r.value);
    const [positions, departments] = await Promise.all([
      distinct('position'),
      distinct('department'),
    ]);
    return { positions, departments };
  }

  /** Active employees, lightest fields only, for dashboards. */
  findActive(): Promise<EmployeeSummary[]> {
    return this.employees.find({
      where: { isActive: true },
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
        department: true,
        position: true,
      },
      order: { fullName: 'ASC' },
    });
  }

  /** Returns the employee when the credentials match an active account; the hash never leaves this service. */
  async validateCredentials(
    email: string,
    password: string,
  ): Promise<EmployeeView | null> {
    const employee = await this.findWithHash('e.email = :email', { email });
    if (
      !employee?.isActive ||
      !(await compare(password, employee.passwordHash))
    )
      return null;
    const { passwordHash: _hash, ...view } = employee;
    return view;
  }

  async changePassword(
    id: number,
    currentPassword: string,
    newPassword: string,
  ): Promise<{ id: number }> {
    const employee = await this.findWithHash('e.id = :id', { id });
    if (!employee)
      throw rpcError(HttpStatus.NOT_FOUND, `Employee ${id} not found`);
    if (!(await compare(currentPassword, employee.passwordHash))) {
      throw rpcError(HttpStatus.BAD_REQUEST, 'Current password is incorrect');
    }
    employee.passwordHash = await hash(newPassword, BCRYPT_ROUNDS);
    employee.passwordChangedAt = new Date();
    await this.employees.save(employee);
    return { id };
  }

  private findWithHash(where: string, params: Record<string, unknown>) {
    return this.employees
      .createQueryBuilder('e')
      .addSelect('e.passwordHash')
      .where(where, params)
      .getOne();
  }

  private async assertUnique(
    { email, employeeCode }: UpdateEmployeeDto,
    exceptId?: number,
  ) {
    const others = exceptId ? { id: Not(exceptId) } : {};
    const checks = [
      { field: 'email', where: email && { ...others, email } },
      {
        field: 'employeeCode',
        where: employeeCode && { ...others, employeeCode },
      },
    ];
    for (const { field, where } of checks) {
      if (
        where &&
        (await this.employees.exists({ where, withDeleted: true }))
      ) {
        throw rpcError(
          HttpStatus.CONFLICT,
          `${field} is already used by another employee`,
        );
      }
    }
  }
}

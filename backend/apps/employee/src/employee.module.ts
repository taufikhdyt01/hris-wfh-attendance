import { env, mysqlOptions } from '@app/common';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EmployeeController } from './employee.controller';
import { Employee } from './employee.entity';
import { EmployeeService } from './employee.service';
import { CreateEmployees1764900000000 } from './migrations/1764900000000-CreateEmployees';
import { AddPasswordChangedAt1765100000000 } from './migrations/1765100000000-AddPasswordChangedAt';

@Module({
  imports: [
    TypeOrmModule.forRoot(
      mysqlOptions(
        env('EMPLOYEE_DB_NAME', 'employee_db'),
        [Employee],
        [CreateEmployees1764900000000, AddPasswordChangedAt1765100000000],
      ),
    ),
    TypeOrmModule.forFeature([Employee]),
  ],
  controllers: [EmployeeController],
  providers: [EmployeeService],
})
export class EmployeeModule {}

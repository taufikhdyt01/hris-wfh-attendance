import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { DataSourceOptions } from 'typeorm';
import { env, envInt } from './env';

/** MySQL connection for a service-owned database; schema is managed by migrations only. */
export function mysqlOptions(
  database: string,
  entities: NonNullable<DataSourceOptions['entities']>,
  migrations: NonNullable<DataSourceOptions['migrations']>,
): TypeOrmModuleOptions {
  return {
    type: 'mysql',
    host: env('DB_HOST', '127.0.0.1'),
    port: envInt('DB_PORT', 3306),
    username: env('DB_USER', 'root'),
    password: env('DB_PASSWORD', ''),
    database,
    entities,
    migrations,
    migrationsRun: true,
    synchronize: false,
    timezone: 'Z',
    extra: {
      // MySQL 8 users (caching_sha2_password) need the server's RSA key when connecting without TLS.
      // Only turn this on where the network to MySQL is private, e.g. the Docker Compose network.
      allowPublicKeyRetrieval:
        env('DB_ALLOW_PUBLIC_KEY_RETRIEVAL', 'false') === 'true',
    },
  };
}

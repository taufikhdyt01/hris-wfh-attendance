-- Docker only: the services connect as MYSQL_USER (created by the mysql image), limited to their own databases.
GRANT ALL PRIVILEGES ON employee_db.* TO 'hris'@'%';
GRANT ALL PRIVILEGES ON attendance_db.* TO 'hris'@'%';

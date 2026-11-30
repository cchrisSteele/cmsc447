"""Seed a disposable staff account in a development database only."""
from auth import create_account, login_account
from database.database import execute_query
from database.tables import ADMIN_SCHEMA

USERNAME = 'test_staff'
EMAIL = 'test_staff@example.com'
PASSWORD = 'TestStaff123!'


def main():
    execute_query(ADMIN_SCHEMA)
    result = create_account(USERNAME, EMAIL, PASSWORD)
    if not result['success']:
        if not login_account(USERNAME, PASSWORD)['success']:
            raise SystemExit(result['message'])
        print('Test account already exists.')
    else:
        print('Test account created.')
    if not login_account(USERNAME, PASSWORD)['success']:
        raise SystemExit('Login verification failed.')
    print(f'Username: {USERNAME}\nEmail: {EMAIL}\nPassword: {PASSWORD}')


if __name__ == '__main__':
    main()

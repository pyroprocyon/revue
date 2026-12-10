\getenv app_password APP_PASSWORD
SELECT 'CREATE ROLE e2e_app' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'e2e_app')
\gexec
ALTER ROLE e2e_app LOGIN PASSWORD :'app_password';
GRANT USAGE ON SCHEMA public TO e2e_app;

ALTER DEFAULT PRIVILEGES FOR ROLE e2e IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO e2e_app;
ALTER DEFAULT PRIVILEGES FOR ROLE e2e IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO e2e_app;

-- Default privileges cover only tables and sequences created later, and a preview's database can already have them.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO e2e_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO e2e_app;

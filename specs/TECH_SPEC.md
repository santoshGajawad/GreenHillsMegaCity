# Technical Specification

## Starter stack
- React + TypeScript + Vite
- CSS (responsive)
- Browser localStorage for the local prototype
- Excel/CSV expense import, CSV export, and JSON backup/restore

## Production direction
- Frontend: React + TypeScript
- Backend: Node.js API (Fastify/Express) or equivalent
- Database: PostgreSQL for hosted multi-user deployments; SQLite acceptable for a single-server installation
- Authentication: secure session-based authentication; role-based access (Admin, Treasurer, Read-only)
- File storage: private object storage for receipts, with access controls
- Deployment: Docker Compose for self-hosting; HTTPS reverse proxy

## Architecture boundaries
- Separate accounting/domain logic from UI components.
- Use integer paise for monetary values.
- Validate inputs on both client and server.
- Keep report queries deterministic and testable.
- Add schema migrations and automated backups before production use.
- Keep configuration (flat counts, categories, fiscal year) out of hard-coded UI logic.

## Quality gates
- `npm run build`
- Unit tests for allocation and settlement
- Integration tests for create/edit/delete and month filtering
- Verify CSV escaping and JSON restore validation

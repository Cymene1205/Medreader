import { PrismaClient } from '@prisma/client'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

// Production: only warn/error (default).
// Development: warn/error too. Query logs are opt-in via PRISMA_LOG_QUERIES=1
// because batch inserts (e.g. 150k+ knowledge terms) print gigantic SQL
// statements into dev.log and slow every request down.
export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log:
      process.env.NODE_ENV === 'development' && process.env.PRISMA_LOG_QUERIES === '1'
        ? ['query', 'warn', 'error']
        : ['warn', 'error'],
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db

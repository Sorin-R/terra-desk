// A broken connection must never return to the pool with an open transaction or session lock.
type Session = {
  query: (sql: string) => Promise<unknown>
  release: (destroy?: boolean) => void
}

export async function inTransaction<C extends Session, T>(db: C, fn: (db: C) => Promise<T>) {
  let destroy = false
  try {
    await db.query('BEGIN')
    const result = await fn(db)
    await db.query('COMMIT')
    return result
  } catch (error) {
    try {
      await db.query('ROLLBACK')
    } catch {
      // Preserve the original failure for callers and discard the uncertain connection.
      destroy = true
    }
    throw error
  } finally {
    db.release(destroy)
  }
}

export async function releaseReader(db: Session) {
  let destroy = true
  try {
    await db.query('SELECT pg_advisory_unlock(43102)')
    destroy = false
  } finally {
    db.release(destroy)
  }
}

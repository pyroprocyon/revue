package com.revue.shared.infrastructure;

import com.zaxxer.hikari.HikariDataSource;
import com.zaxxer.hikari.HikariPoolMXBean;
import java.sql.SQLException;
import javax.sql.DataSource;

/**
 * Tells whether the app holds a database connection. The pool closes a connection after four idle minutes and the
 * hosted database pauses after five, so an open connection means the database is awake.
 */
public final class DatabaseConnections {
    private DatabaseConnections() {
    }

    /** Asks only the pool, never the database. A data source without a pool counts as holding one. */
    public static boolean anyOpen(DataSource dataSource) {
        try {
            HikariPoolMXBean pool = dataSource.unwrap(HikariDataSource.class).getHikariPoolMXBean();
            return pool != null && pool.getTotalConnections() > 0;
        } catch (SQLException _) {
            return true;
        }
    }
}

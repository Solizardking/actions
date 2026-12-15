# SPDX-License-Identifier: MIT
"""Local reference reservation ledger. Not a treasury or signing service."""
import re
import sqlite3
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS reward_reservations (
  payment_id TEXT PRIMARY KEY,
  intent_digest TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) WITHOUT ROWID;
"""

def reserve(path: Path, payment_id: str, intent_digest: str) -> str:
    if str(path) == ":memory:":
        raise ValueError("persistent file required")
    if not re.fullmatch(r"github:[1-9][0-9]{0,19}:pr:[1-9][0-9]{0,19}:reward", payment_id):
        raise ValueError("invalid reward slot")
    if not re.fullmatch(r"[0-9a-f]{64}", intent_digest):
        raise ValueError("invalid digest")
    conn = sqlite3.connect(path, timeout=15, isolation_level=None)
    try:
        conn.execute("PRAGMA synchronous=FULL")
        conn.execute("BEGIN IMMEDIATE")
        conn.execute(SCHEMA)
        row = conn.execute("SELECT intent_digest FROM reward_reservations WHERE payment_id=?", (payment_id,)).fetchone()
        if row is None:
            conn.execute("INSERT INTO reward_reservations(payment_id,intent_digest) VALUES (?,?)", (payment_id,intent_digest))
            result = "RESERVED_FOR_REVIEW"
        elif row[0] == intent_digest:
            result = "ALREADY_RESERVED"
        else:
            result = "CONFLICT"
        conn.execute("COMMIT")
        return result
    except BaseException:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise
    finally:
        conn.close()

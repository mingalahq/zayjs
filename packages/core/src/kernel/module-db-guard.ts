import type { ModuleScopedTableAccess, ModuleTrustLevel } from "@zay/types";

export interface ModuleDatabaseScope {
  moduleName: string;
  tablePrefix: string;
  ownedTables: string[];
  trustLevel: ModuleTrustLevel;
  readAccess: string[];
}

export class ModuleDatabaseIsolationError extends Error {
  readonly moduleName: string;
  readonly tableName?: string;

  constructor(moduleName: string, message: string, tableName?: string) {
    super(`[ModuleDB:${moduleName}] ${message}`);
    this.name = "ModuleDatabaseIsolationError";
    this.moduleName = moduleName;
    this.tableName = tableName;
  }
}

const VALID_SQL_IDENT = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

function assertValidIdentifier(moduleName: string, ident: string, kind: string): string {
  if (!VALID_SQL_IDENT.test(ident)) {
    throw new ModuleDatabaseIsolationError(moduleName, `Invalid SQL ${kind} identifier "${ident}"`);
  }

  return ident;
}

/**
 * Strips SQL comments and string literals while preserving double-quoted identifiers
 * so table-name scanning inspects only actual SQL structure, not data values.
 * Fails closed on unterminated comments, quotes, or dollar-quoted strings.
 */
function skipBlockComment(rawSql: string, start: number, moduleName: string): number {
  let depth = 1;
  let i = start + 2;

  while (i < rawSql.length && depth > 0) {
    if (rawSql[i] === "/" && rawSql[i + 1] === "*") {
      depth++;
      i += 2;
    } else if (rawSql[i] === "*" && rawSql[i + 1] === "/") {
      depth--;
      i += 2;
    } else {
      i++;
    }
  }

  if (depth > 0) {
    throw new ModuleDatabaseIsolationError(moduleName, "Unterminated SQL block comment");
  }

  return i;
}

function readDoubleQuotedIdentifier(
  rawSql: string,
  start: number,
  moduleName: string,
): { text: string; nextIndex: number } {
  let ident = '"';
  let i = start + 1;

  while (i < rawSql.length) {
    if (rawSql[i] === '"' && rawSql[i + 1] === '"') {
      ident += '""';
      i += 2;
    } else if (rawSql[i] === '"') {
      return { text: `${ident}"`, nextIndex: i + 1 };
    } else {
      ident += rawSql[i];
      i++;
    }
  }

  throw new ModuleDatabaseIsolationError(moduleName, "Unterminated double-quoted SQL identifier");
}

function skipDollarQuotedString(rawSql: string, start: number, moduleName: string): number | null {
  const tagMatch = /^\$([a-zA-Z_][a-zA-Z0-9_]*)?\$/.exec(rawSql.slice(start));

  if (!tagMatch) {
    return null;
  }

  const tag = tagMatch[0];
  const endIdx = rawSql.indexOf(tag, start + tag.length);

  if (endIdx === -1) {
    throw new ModuleDatabaseIsolationError(
      moduleName,
      "Unterminated dollar-quoted SQL string literal",
    );
  }

  return endIdx + tag.length;
}

function skipSingleQuotedString(
  rawSql: string,
  start: number,
  allowBackslashEscape: boolean,
  moduleName: string,
): number {
  let i = start;

  while (i < rawSql.length) {
    if (allowBackslashEscape && rawSql[i] === "\\" && i + 1 < rawSql.length) {
      i += 2;
    } else if (rawSql[i] === "'" && rawSql[i + 1] === "'") {
      i += 2;
    } else if (rawSql[i] === "'") {
      return i + 1;
    } else {
      i++;
    }
  }

  throw new ModuleDatabaseIsolationError(
    moduleName,
    allowBackslashEscape
      ? "Unterminated escape-quoted SQL string literal"
      : "Unterminated single-quoted SQL string literal",
  );
}

function consumeSqlToken(
  rawSql: string,
  index: number,
  moduleName: string,
): { replacement: string; nextIndex: number } {
  const ch = rawSql[index]!;
  const next = rawSql[index + 1];

  if (ch === "-" && next === "-") {
    const nl = rawSql.indexOf("\n", index + 2);
    return { replacement: " ", nextIndex: nl === -1 ? rawSql.length : nl };
  }

  if (ch === "/" && next === "*") {
    return { replacement: " ", nextIndex: skipBlockComment(rawSql, index, moduleName) };
  }

  if (ch === '"') {
    const ident = readDoubleQuotedIdentifier(rawSql, index, moduleName);
    return { replacement: ident.text, nextIndex: ident.nextIndex };
  }

  if (ch === "$") {
    const afterDollar = skipDollarQuotedString(rawSql, index, moduleName);

    if (afterDollar !== null) {
      return { replacement: " '' ", nextIndex: afterDollar };
    }
  }

  if ((ch === "E" || ch === "e") && next === "'") {
    return {
      replacement: " '' ",
      nextIndex: skipSingleQuotedString(rawSql, index + 2, true, moduleName),
    };
  }

  if (ch === "'") {
    return {
      replacement: " '' ",
      nextIndex: skipSingleQuotedString(rawSql, index + 1, false, moduleName),
    };
  }

  return { replacement: ch, nextIndex: index + 1 };
}

function stripSqlCommentsAndLiterals(rawSql: string, moduleName = "unknown"): string {
  let out = "";
  let i = 0;

  while (i < rawSql.length) {
    const token = consumeSqlToken(rawSql, i, moduleName);
    out += token.replacement;
    i = token.nextIndex;
  }

  return out;
}

function parseTableToken(rawToken: string): {
  schemaName?: string;
  tableName: string;
  isSchemaQualified: boolean;
} {
  const cleaned = rawToken.replace(/"/g, "").trim().toLowerCase();
  const parts = cleaned.split(".");
  const isSchemaQualified = parts.length > 1;
  const schemaName = isSchemaQualified ? parts[0] : undefined;
  const tableName = parts[parts.length - 1] ?? cleaned;

  return { schemaName, tableName, isSchemaQualified };
}

function normalizeTableToken(rawToken: string): string {
  return parseTableToken(rawToken).tableName;
}

/**
 * Extracts top-level CTE aliases only when the query starts with `WITH`.
 * Nested subquery CTEs are intentionally NOT exempted globally so a subquery
 * `WITH users AS (...)` cannot shadow and unlock an outer `FROM users`.
 */
function extractTopLevelCteAliases(sanitizedSql: string): Set<string> {
  const aliases = new Set<string>();

  if (!/^\s*WITH\b/i.test(sanitizedSql)) {
    return aliases;
  }

  let depth = 0;
  let topLevelPrefix = "";

  for (let i = 0; i < sanitizedSql.length; i++) {
    const ch = sanitizedSql[i]!;

    if (ch === "(") {
      if (depth === 0) {
        topLevelPrefix += "(";
      }

      depth++;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);

      if (depth === 0) {
        topLevelPrefix += ")";
      }
    } else if (depth === 0) {
      topLevelPrefix += ch;
    }
  }

  const cteRegex = /\b(?:WITH(?:\s+RECURSIVE)?|,)\s+("?[a-zA-Z_][a-zA-Z0-9_]*"?)\s+AS\s*\(/gi;
  let match: RegExpExecArray | null = cteRegex.exec(topLevelPrefix);

  while (match !== null) {
    if (match[1]) {
      aliases.add(normalizeTableToken(match[1]));
    }

    match = cteRegex.exec(topLevelPrefix);
  }

  return aliases;
}

function isOwnedTable(tableName: string, scope: ModuleDatabaseScope): boolean {
  const normalized = tableName.toLowerCase();

  if (scope.ownedTables.some((t) => t.toLowerCase() === normalized)) {
    return true;
  }

  return scope.tablePrefix.length > 0 && normalized.startsWith(scope.tablePrefix.toLowerCase());
}

export function splitModuleSqlStatements(rawSql: string): string[] {
  const sanitized = stripSqlCommentsAndLiterals(rawSql);
  return sanitized
    .split(";")
    .map((stmt) => stmt.trim())
    .filter((stmt) => stmt.length > 0);
}

function assertOwnedWriteTarget(rawTarget: string, scope: ModuleDatabaseScope): void {
  const { schemaName, tableName, isSchemaQualified } = parseTableToken(rawTarget);

  if (isSchemaQualified && schemaName && schemaName !== "public") {
    throw new ModuleDatabaseIsolationError(
      scope.moduleName,
      `Write/DDL operation in non-public schema "${schemaName}" is denied`,
      `${schemaName}.${tableName}`,
    );
  }

  if (tableName && !isOwnedTable(tableName, scope)) {
    throw new ModuleDatabaseIsolationError(
      scope.moduleName,
      `Write/DDL operation on table "${tableName}" is outside module ownership (prefix "${scope.tablePrefix}")`,
      tableName,
    );
  }
}

function assertWriteTargetsOwned(sqlText: string, scope: ModuleDatabaseScope): void {
  const writePatterns = [
    /\bINSERT\s+INTO\s+((?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?)/gi,
    /\bUPDATE\s+(?:ONLY\s+)?((?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?)/gi,
    /\bDELETE\s+FROM\s+(?:ONLY\s+)?((?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?)/gi,
    /\bMERGE\s+INTO\s+((?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?)/gi,
    /\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?((?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?)/gi,
    /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?((?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?)/gi,
    /\bCREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?(?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\s+)?ON\s+(?:ONLY\s+)?((?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?)/gi,
    /\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:MATERIALIZED\s+)?VIEW\s+((?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?)/gi,
    /\bSELECT\b[\s\S]*?\bINTO\s+(?:TEMP(?:ORARY)?\s+|UNLOGGED\s+)?(?:TABLE\s+)?((?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?)/gi,
  ];

  for (const pattern of writePatterns) {
    let match: RegExpExecArray | null = pattern.exec(sqlText);

    while (match !== null) {
      assertOwnedWriteTarget(match[1] ?? "", scope);
      match = pattern.exec(sqlText);
    }
  }

  const multiTargetWritePatterns = [
    /\bTRUNCATE\s+(?:TABLE\s+)?(?:ONLY\s+)?((?:(?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?(?:\s*,\s*(?:ONLY\s+)?(?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?)*))/gi,
    /\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?((?:(?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?(?:\s*,\s*(?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?)*))/gi,
    /\bDROP\s+(?:MATERIALIZED\s+)?VIEW\s+(?:IF\s+EXISTS\s+)?((?:(?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?(?:\s*,\s*(?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?)*))/gi,
    /\bDROP\s+INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+EXISTS\s+)?((?:(?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?(?:\s*,\s*(?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?)*))/gi,
  ];

  for (const pattern of multiTargetWritePatterns) {
    let match: RegExpExecArray | null = pattern.exec(sqlText);

    while (match !== null) {
      for (const item of (match[1] ?? "").split(",")) {
        const cleanedTarget = item.trim().replace(/^ONLY\s+/i, "");

        if (cleanedTarget) {
          assertOwnedWriteTarget(cleanedTarget, scope);
        }
      }

      match = pattern.exec(sqlText);
    }
  }
}

/**
 * Validates that a SQL statement executed by a custom module respects its declared
 * `tablePrefix`, `ownedTables`, `readAccess`, and `trustLevel` boundaries.
 */
export function validateModuleSqlScope(rawSql: string, scope: ModuleDatabaseScope): void {
  const sanitized = stripSqlCommentsAndLiterals(rawSql, scope.moduleName).trim();

  if (!sanitized) {
    return;
  }

  // 1. Reject multi-statement batches (allow a single optional trailing semicolon)
  const withoutTrailingSemi = sanitized.replace(/;\s*$/, "");

  if (withoutTrailingSemi.includes(";")) {
    throw new ModuleDatabaseIsolationError(
      scope.moduleName,
      "Multiple SQL statements in a single module query are not permitted",
    );
  }

  // 2. Reject privileged session / system / dynamic SQL / server-side file commands
  if (
    /^SET\s+(?:LOCAL\s+|SESSION\s+|TRANSACTION\s+)?(?:ROLE|SEARCH_PATH|CONSTRAINTS|SESSION|CONFIG|[a-zA-Z_][a-zA-Z0-9_.]*\s*(?:=|TO\b))/i.test(
      withoutTrailingSemi,
    ) ||
    /\b(?:SET\s+(?:LOCAL\s+|SESSION\s+)?ROLE|RESET\s+(?:ROLE|ALL|[a-zA-Z_])|PREPARE\s+|EXECUTE\s+|DEALLOCATE\s+|LISTEN\s+|NOTIFY\s+|COPY\s+|CREATE\s+EXTENSION|ALTER\s+(?:SYSTEM|ROLE|USER|DATABASE|SCHEMA)|DO(?:\s|$|')|CREATE\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|PROCEDURE|TRIGGER)\b|CALL\s+|GRANT\s+|REVOKE\s+|LOCK\s+TABLE\b)/i.test(
      withoutTrailingSemi,
    ) ||
    /\b(?:pg_read_file|pg_read_binary_file|pg_ls_dir|pg_stat_file|pg_terminate_backend|pg_cancel_backend|pg_reload_conf|current_setting|set_config|query_to_xml|table_to_xml|cursor_to_xml|query_to_xmlschema|table_to_xml_and_xmlschema|query_to_xml_and_xmlschema|database_to_xml|schema_to_xml|lo_import|lo_export|lo_get|lo_put|dblink(?:_exec|_connect|_send_query)?)\s*\(/i.test(
      withoutTrailingSemi,
    )
  ) {
    throw new ModuleDatabaseIsolationError(
      scope.moduleName,
      "Privileged PostgreSQL session, dynamic SQL, routine, permission, or file commands are forbidden in module queries",
    );
  }

  const cteAliases = extractTopLevelCteAliases(withoutTrailingSemi);
  const readAllowed = new Set(scope.readAccess.map((t) => t.toLowerCase()));

  // 3. Enforce write / DDL targets (always restricted to owned public tables)
  assertWriteTargetsOwned(withoutTrailingSemi, scope);

  // 4. Enforce read targets in "scoped" mode (including comma-separated FROM table lists)
  if (scope.trustLevel === "scoped") {
    assertScopedReadTargetsAllowed(withoutTrailingSemi, cteAliases, readAllowed, scope);
  }
}

function assertSingleReadTargetAllowed(
  rawTarget: string,
  afterToken: string,
  cteAliases: ReadonlySet<string>,
  readAllowed: ReadonlySet<string>,
  scope: ModuleDatabaseScope,
): void {
  const cleaned = rawTarget.replace(/"/g, "").trim().toLowerCase();
  const parts = cleaned.split(".");
  const isSchemaQualified = parts.length > 1;
  const schemaName = isSchemaQualified ? parts[0] : undefined;
  const tableName = parts[parts.length - 1] ?? cleaned;
  const isFunctionCall = /^\s*\(/.test(afterToken);

  if (isSchemaQualified && schemaName && schemaName !== "public") {
    throw new ModuleDatabaseIsolationError(
      scope.moduleName,
      `Read access to non-public schema "${schemaName}" is denied for scoped module`,
      cleaned,
    );
  }

  if (
    tableName &&
    !isFunctionCall &&
    (isSchemaQualified || !cteAliases.has(tableName)) &&
    !isOwnedTable(tableName, scope) &&
    !readAllowed.has(tableName)
  ) {
    throw new ModuleDatabaseIsolationError(
      scope.moduleName,
      `Read access to table "${tableName}" is denied for scoped module (declare it in manifest.readAccess or use RemoteQuery)`,
      tableName,
    );
  }
}

function assertScopedReadTargetsAllowed(
  sqlText: string,
  cteAliases: ReadonlySet<string>,
  readAllowed: ReadonlySet<string>,
  scope: ModuleDatabaseScope,
): void {
  const readPatterns = [
    /\bFROM\s+(?:ONLY\s+)?((?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?)/gi,
    /\bJOIN\s+(?:ONLY\s+)?((?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?)/gi,
    /(?:^|\(\s*|\bUNION(?:\s+ALL)?\s+|\bINTERSECT\s+|\bEXCEPT\s+)TABLE\s+(?:ONLY\s+)?((?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?)/gi,
    /\bDELETE\s+FROM\b[\s\S]*?\bUSING\s+(?:ONLY\s+)?((?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?)/gi,
  ];

  for (const pattern of readPatterns) {
    let match: RegExpExecArray | null = pattern.exec(sqlText);

    while (match !== null) {
      const afterMatch = sqlText.slice(match.index + match[0].length);
      assertSingleReadTargetAllowed(match[1] ?? "", afterMatch, cteAliases, readAllowed, scope);

      if (pattern.source.startsWith("\\bFROM")) {
        assertCommaFromTargetsAllowed(afterMatch, cteAliases, readAllowed, scope);
      }

      match = pattern.exec(sqlText);
    }
  }
}

function assertCommaFromTargetsAllowed(
  afterMatch: string,
  cteAliases: ReadonlySet<string>,
  readAllowed: ReadonlySet<string>,
  scope: ModuleDatabaseScope,
): void {
  const clauseEnd = afterMatch.search(
    /\b(?:WHERE|JOIN|LEFT|RIGHT|INNER|OUTER|FULL|CROSS|GROUP|ORDER|HAVING|LIMIT|OFFSET|UNION|INTERSECT|EXCEPT|FOR|ON|USING)\b|\)/i,
  );
  const fromTail = clauseEnd === -1 ? afterMatch : afterMatch.slice(0, clauseEnd);
  const commaTablePattern =
    /,\s*(?:ONLY\s+)?((?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\.)?"?[a-zA-Z_][a-zA-Z0-9_]*"?)/gi;
  let commaMatch = commaTablePattern.exec(fromTail);

  while (commaMatch !== null) {
    const afterComma = fromTail.slice(commaMatch.index + commaMatch[0].length);
    assertSingleReadTargetAllowed(commaMatch[1] ?? "", afterComma, cteAliases, readAllowed, scope);
    commaMatch = commaTablePattern.exec(fromTail);
  }
}

export function createScopedTableAccess<TRow = Record<string, unknown>>(
  executor: {
    query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  },
  tableName: string,
  scope: ModuleDatabaseScope,
): ModuleScopedTableAccess<TRow> {
  const safeTable = assertValidIdentifier(scope.moduleName, tableName, "table");

  if (!isOwnedTable(safeTable, scope)) {
    throw new ModuleDatabaseIsolationError(
      scope.moduleName,
      `Table "${safeTable}" is not owned by module (expected prefix "${scope.tablePrefix}")`,
      safeTable,
    );
  }

  return {
    tableName: safeTable,

    async findById(id: string, idColumn = "id"): Promise<TRow | null> {
      const col = assertValidIdentifier(scope.moduleName, idColumn, "column");
      const result = await executor.query<TRow>(
        `SELECT * FROM "${safeTable}" WHERE "${col}" = $1 LIMIT 1`,
        [id],
      );

      return result.rows[0] ?? null;
    },

    async findMany(options = {}): Promise<TRow[]> {
      const params: unknown[] = [];
      const clauses: string[] = [];

      if (options.where) {
        for (const [key, value] of Object.entries(options.where)) {
          if (value === undefined) {
            continue;
          }

          const col = assertValidIdentifier(scope.moduleName, key, "column");

          if (value === null) {
            clauses.push(`"${col}" IS NULL`);
          } else {
            params.push(value);
            clauses.push(`"${col}" = $${params.length}`);
          }
        }
      }

      let sql = `SELECT * FROM "${safeTable}"`;

      if (clauses.length > 0) {
        sql += ` WHERE ${clauses.join(" AND ")}`;
      }

      if (options.orderBy) {
        const orderCol = assertValidIdentifier(scope.moduleName, options.orderBy.column, "column");
        const dir = options.orderBy.direction === "desc" ? "DESC" : "ASC";
        sql += ` ORDER BY "${orderCol}" ${dir}`;
      }

      if (options.limit !== undefined) {
        params.push(Math.max(0, Math.floor(options.limit)));
        sql += ` LIMIT $${params.length}`;
      }

      if (options.offset !== undefined) {
        params.push(Math.max(0, Math.floor(options.offset)));
        sql += ` OFFSET $${params.length}`;
      }

      const result = await executor.query<TRow>(sql, params);

      return result.rows;
    },

    async insert(values: Record<string, unknown>): Promise<TRow> {
      const entries = Object.entries(values).filter(([, v]) => v !== undefined);

      if (entries.length === 0) {
        throw new ModuleDatabaseIsolationError(
          scope.moduleName,
          `Cannot insert empty record into "${safeTable}"`,
          safeTable,
        );
      }

      const cols = entries.map(
        ([k]) => `"${assertValidIdentifier(scope.moduleName, k, "column")}"`,
      );
      const placeholders = entries.map((_, idx) => `$${idx + 1}`);
      const params = entries.map(([, v]) => v);
      const result = await executor.query<TRow>(
        `INSERT INTO "${safeTable}" (${cols.join(", ")}) VALUES (${placeholders.join(", ")}) RETURNING *`,
        params,
      );
      const inserted = result.rows[0];

      if (!inserted) {
        throw new ModuleDatabaseIsolationError(
          scope.moduleName,
          `Insert into "${safeTable}" returned no row`,
          safeTable,
        );
      }

      return inserted;
    },

    async updateById(
      id: string,
      patch: Record<string, unknown>,
      idColumn = "id",
    ): Promise<TRow | null> {
      const col = assertValidIdentifier(scope.moduleName, idColumn, "column");
      const entries = Object.entries(patch).filter(([, v]) => v !== undefined);

      if (entries.length === 0) {
        return this.findById(id, idColumn);
      }

      const params: unknown[] = [];
      const sets = entries.map(([k, v]) => {
        const safeCol = assertValidIdentifier(scope.moduleName, k, "column");
        params.push(v);

        return `"${safeCol}" = $${params.length}`;
      });
      params.push(id);
      const result = await executor.query<TRow>(
        `UPDATE "${safeTable}" SET ${sets.join(", ")} WHERE "${col}" = $${params.length} RETURNING *`,
        params,
      );

      return result.rows[0] ?? null;
    },

    async deleteById(id: string, idColumn = "id"): Promise<boolean> {
      const col = assertValidIdentifier(scope.moduleName, idColumn, "column");
      const result = await executor.query<Record<string, unknown>>(
        `DELETE FROM "${safeTable}" WHERE "${col}" = $1 RETURNING "${col}"`,
        [id],
      );

      return result.rows.length > 0;
    },
  };
}

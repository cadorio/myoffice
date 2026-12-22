'use strict';

// Proteção contra injeção de SQL (src/js/sqlguard.js): textos com escape em cada dialeto e
// consultas só de leitura que não escondem outras instruções.
const assert = require('node:assert/strict');
const G = require('../src/js/sqlguard.js');
const initSqlJs = require('sql.js');

const blocked = (sql, kind) => assert.ok(G.readOnlyProblem(sql, kind), `devia ser recusado (${kind}): ${sql}`);
const allowed = (sql, kind) => assert.equal(G.readOnlyProblem(sql, kind), null, `devia passar (${kind}): ${sql}`);

(async () => {
  // Consultas normais passam, incluindo ';' e palavras perigosas dentro de textos, nomes e comentários.
  for (const kind of ['mysql', 'postgres', 'mssql', 'sqlite']) {
    allowed("SELECT * FROM t WHERE a = 'x; DROP TABLE t'", kind);
    allowed('SELECT nome, COUNT(*) FROM t GROUP BY nome ORDER BY 2 DESC;', kind);
    allowed("SELECT REPLACE(nome, 'a', 'b') FROM t -- ; DELETE FROM t", kind);
    allowed('WITH x AS (SELECT 1 AS n) SELECT n FROM x', kind);
    allowed('SELECT "update", "delete" FROM t /* ; DROP TABLE t */', kind);
  }
  // Instruções escondidas, DML dentro de WITH, SELECT INTO e acesso a ficheiros são recusados.
  for (const kind of ['mysql', 'postgres', 'mssql', 'sqlite']) {
    blocked('SELECT 1; DROP TABLE t', kind);
    blocked('DELETE FROM t', kind);
    blocked('WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d', kind);
    blocked('SELECT * INTO copia FROM t', kind);
    blocked('', kind);
    blocked('SELECT 1\0', kind);
  }
  blocked("SELECT 1 EXEC xp_cmdshell 'dir'", 'mssql'); // o SQL Server aceita instruções sem ';'
  blocked("SELECT * FROM OPENROWSET('SQLNCLI', 'x', 'SELECT 1')", 'mssql');
  blocked("SELECT pg_read_file('/etc/passwd')", 'postgres');
  blocked("SELECT LOAD_FILE('/etc/passwd')", 'mysql');
  blocked("SELECT * FROM t INTO OUTFILE '/tmp/x'", 'mysql');
  // A barra invertida só escapa no MySQL (e no E'…' do PostgreSQL): cada dialeto vê as suas instruções.
  blocked("SELECT * FROM t WHERE a = 'x\\'' ; DROP TABLE t; -- '", 'mysql');
  blocked("SELECT 'a\\' ; DROP TABLE t; --'", 'postgres');
  allowed("SELECT 'a\\' ; DROP TABLE t; --'", 'mysql');
  allowed("SELECT E'a\\' ; DROP TABLE t; --'", 'postgres');

  // Textos: aspas e barras invertidas não fecham o texto.
  assert.equal(G.stringLiteral('postgres', "O'Neil"), "'O''Neil'");
  assert.equal(G.stringLiteral('mysql', "x\\' OR 1=1 -- "), "'x\\\\'' OR 1=1 -- '");
  assert.equal(G.stringLiteral('mssql', 'ação'), "N'ação'");
  assert.equal(G.stringLiteral('sqlite', 12.5), '12.5');
  assert.equal(G.stringLiteral('sqlite', null), 'NULL');
  assert.equal(G.stringLiteral('sqlite', 'a\0b'), "'ab'");
  assert.throws(() => G.identifier('a\0b'));
  assert.throws(() => G.identifier('x'.repeat(129)));

  // Num SQLite real, valores maliciosos escritos com stringLiteral são só texto.
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run('CREATE TABLE t (a TEXT); INSERT INTO t VALUES (\'ok\')');
  for (const evil of ["x'); DROP TABLE t; --", "' OR '1'='1", "\\'; DROP TABLE t; --"]) {
    const sql = `SELECT COUNT(*) FROM t WHERE a = ${G.stringLiteral('sqlite', evil)}`;
    allowed(sql, 'sqlite');
    assert.equal(db.exec(sql)[0].values[0][0], 0);
  }
  assert.equal(db.exec('SELECT COUNT(*) FROM t')[0].values[0][0], 1); // a tabela continua lá
  console.log('Testes da proteção contra injeção de SQL passaram.');
})().catch((e) => { console.error(e); process.exit(1); });

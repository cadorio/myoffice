// Proteção contra injeção de SQL, partilhada pela página (Bases de dados) e pelo processo principal
// (dbserver.js, ligações a servidores).
//
// - stringLiteral(): escreve um valor como texto SQL seguro em cada dialeto (no MySQL a barra
//   invertida também é um carácter de escape, por isso não basta duplicar as aspas).
// - statements(): divide o SQL em instruções, ignorando o que está dentro de textos, nomes entre
//   aspas e comentários (um ';' dentro de 'a;b' não separa nada).
// - readOnlyProblem(): diz porque é que um SQL não é uma consulta só de leitura (várias
//   instruções, INSERT/DROP/EXEC escondidos depois de um SELECT, SELECT … INTO, etc.).
// - identifier(): valida um nome de tabela ou campo antes de o pôr entre aspas.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.MO = root.MO || {}).SqlGuard = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Palavras que alteram dados, estrutura, permissões ou chegam ao sistema de ficheiros.
  // Como a consulta tem de começar por SELECT/WITH/…, só interessam as palavras que podem aparecer
  // a meio dela: DML dentro de um WITH, uma segunda instrução sem ';' (o SQL Server aceita) e
  // funções que leem ficheiros ou outros servidores.
  const WRITE_WORDS = new Set(['insert', 'update', 'delete', 'merge', 'upsert', 'replace', 'drop', 'alter', 'create', 'truncate', 'rename', 'grant', 'revoke', 'deny', 'exec', 'execute', 'call', 'attach', 'detach', 'pragma', 'vacuum', 'copy', 'lock', 'unlock', 'set', 'begin', 'commit', 'rollback', 'savepoint', 'prepare', 'deallocate', 'handler', 'kill', 'shutdown', 'backup', 'restore', 'dbcc', 'bulk', 'waitfor', 'into', 'outfile', 'dumpfile', 'load_file', 'openrowset', 'opendatasource', 'openquery', 'openxml', 'pg_read_file', 'pg_read_binary_file', 'pg_ls_dir', 'pg_stat_file', 'lo_import', 'lo_export', 'dblink', 'dblink_exec']);
  // Funções com estes nomes são só de leitura quando seguidas de '(' (REPLACE('a','b','c')).
  const FUNCTION_OK = new Set(['replace']);
  const READ_START = new Set(['select', 'with', 'values', 'show', 'explain', 'describe', 'desc', 'table']);

  // Percorre o SQL e devolve as palavras fora de textos e comentários, e as posições dos ';'.
  // kind: 'mysql', 'postgres', 'mssql' ou 'sqlite'. Só no MySQL a barra invertida escapa dentro de
  // um texto; noutros dialetos 'a\\' já é um texto completo (tratá-lo como escape esconderia o resto).
  function scan(sql, kind) {
    const s = String(sql);
    const words = [];
    const splits = [];
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      const n = s[i + 1];
      if (c === '-' && n === '-') { const e = s.indexOf('\n', i); i = e < 0 ? s.length : e + 1; continue; }
      if (c === '#' && kind === 'mysql') { const e = s.indexOf('\n', i); i = e < 0 ? s.length : e + 1; continue; } // comentário do MySQL
      if (c === '/' && n === '*') { const e = s.indexOf('*/', i + 2); i = e < 0 ? s.length : e + 2; continue; }
      if (c === "'" || c === '"' || c === '`') {
        // E'…' do PostgreSQL: a barra invertida escapa, como no MySQL.
        const escapes = kind === 'mysql' || (c === "'" && /[Ee]/.test(s[i - 1] || '') && !/[A-Za-z0-9_$]/.test(s[i - 2] || ''));
        // Texto ou nome entre aspas: a aspa repetida e (MySQL) a barra invertida escapam.
        let j = i + 1;
        while (j < s.length) {
          if (s[j] === '\\' && c !== '`' && escapes) { j += 2; continue; }
          if (s[j] === c) { if (s[j + 1] === c) { j += 2; continue; } break; }
          j++;
        }
        i = j + 1;
        continue;
      }
      if (c === '[') { const e = s.indexOf(']', i); i = e < 0 ? s.length : e + 1; continue; } // nome no SQL Server
      if (c === '$') {
        // Texto com dólares do PostgreSQL: $$ … $$ ou $tag$ … $tag$.
        const m = /^\$[A-Za-z_]*\$/.exec(s.slice(i));
        if (m) { const e = s.indexOf(m[0], i + m[0].length); i = e < 0 ? s.length : e + m[0].length; continue; }
      }
      if (c === ';') { splits.push(i); i++; continue; }
      if (/[A-Za-z_]/.test(c)) {
        let j = i + 1;
        while (j < s.length && /[A-Za-z0-9_$]/.test(s[j])) j++;
        let k = j;
        while (k < s.length && /\s/.test(s[k])) k++;
        words.push({ word: s.slice(i, j).toLowerCase(), at: i, call: s[k] === '(' });
        i = j;
        continue;
      }
      i++;
    }
    return { words, splits };
  }

  // Instruções não vazias (sem os ';').
  function statements(sql, kind) {
    const s = String(sql);
    const { splits } = scan(s, kind);
    const out = [];
    let start = 0;
    for (const p of [...splits, s.length]) {
      const part = s.slice(start, p);
      if (scan(part, kind).words.length) out.push(part.trim());
      start = p + 1;
    }
    return out;
  }

  function readOnlyProblem(sql, kind) {
    if (typeof sql !== 'string' || !sql.trim()) return 'A consulta está vazia.';
    if (sql.includes('\0')) return 'A consulta tem caracteres inválidos.';
    const list = statements(sql, kind);
    if (list.length !== 1) return list.length ? 'Aqui só se executa uma instrução de cada vez (encontrei ' + list.length + ', separadas por ";").' : 'A consulta está vazia.';
    const { words } = scan(list[0], kind);
    if (!READ_START.has(words[0].word)) return 'Aqui só são executadas consultas de leitura (SELECT).';
    const bad = words.find((w) => WRITE_WORDS.has(w.word) && !(w.call && FUNCTION_OK.has(w.word)));
    if (bad) return `Aqui só são executadas consultas de leitura: «${bad.word.toUpperCase()}» altera dados ou o servidor.`;
    if (words.some((w) => /^(xp|sp)_/.test(w.word))) return 'Procedimentos do sistema não são permitidos numa consulta de leitura.';
    return null;
  }

  const isReadOnly = (sql, kind) => readOnlyProblem(sql, kind) === null;

  // Valor como texto SQL. Números finitos vão sem aspas; o resto como texto com escape.
  function stringLiteral(kind, v) {
    if (v == null) return 'NULL';
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    if (typeof v === 'boolean') return v ? '1' : '0';
    let t = String(v).replace(/\0/g, '');
    if (kind === 'mysql') t = t.replace(/\\/g, '\\\\');
    t = t.replace(/'/g, "''");
    // No SQL Server, N'…' guarda acentos e outros caracteres Unicode.
    return (kind === 'mssql' ? 'N' : '') + "'" + t + "'";
  }

  function identifier(name) {
    if (typeof name !== 'string' || !name || name.length > 128 || /[\0-\x1f]/.test(name)) throw new Error('Nome de tabela ou campo inválido.');
    return name;
  }

  return { statements, readOnlyProblem, isReadOnly, stringLiteral, identifier };
});

'use strict';

// Motor de fórmulas da folha de cálculo. Sem dependências do DOM, para poder ser testado em Node.
(function (root) {
  class FError {
    constructor(code) {
      this.code = code;
    }
  }

  const ALIASES = {
    SOMA: 'SUM',
    'MÉDIA': 'AVERAGE',
    MEDIA: 'AVERAGE',
    'MÍNIMO': 'MIN',
    MINIMO: 'MIN',
    'MÁXIMO': 'MAX',
    MAXIMO: 'MAX',
    CONTAR: 'COUNT',
    'CONTAR.VAL': 'COUNTA',
    MEDIANA: 'MEDIAN',
    MODA: 'MODE',
    DESVPAD: 'STDEV_S',
    'DESVPAD.A': 'STDEV_S',
    'DESVPAD.S': 'STDEV_S',
    'DESVPAD.P': 'STDEV_P',
    DESVPADP: 'STDEV_P',
    'STDEV.S': 'STDEV_S',
    'STDEV.P': 'STDEV_P',
    'MODE.SNGL': 'MODE',
    VAR: 'VAR_S',
    'VAR.S': 'VAR_S',
    'VAR.P': 'VAR_P',
    VARP: 'VAR_P',
    PRODUTO: 'PRODUCT',
    SE: 'IF',
    'SE.ERRO': 'IFERROR',
    E: 'AND',
    OU: 'OR',
    'NÃO': 'NOT',
    NAO: 'NOT',
    ARRED: 'ROUND',
    RAIZQ: 'SQRT',
    RAIZ: 'SQRT',
    'POTÊNCIA': 'POWER',
    POTENCIA: 'POWER',
    RESTO: 'MOD',
    CONCATENAR: 'CONCAT',
    CONCATENATE: 'CONCAT',
    'NÚM.CARACT': 'LEN',
    'MAIÚSCULAS': 'UPPER',
    'MINÚSCULAS': 'LOWER',
    COMPACTAR: 'TRIM',
    HOJE: 'TODAY',
    'SOMA.SE': 'SUMIF',
    'SOMA.SES': 'SUMIFS',
    'CONTAR.SE': 'COUNTIF',
    'CONTAR.SES': 'COUNTIFS',
    'CONTAR.VAZIO': 'COUNTBLANK',
    'MÉDIA.SE': 'AVERAGEIF',
    'MEDIA.SE': 'AVERAGEIF',
    SOMARPRODUTO: 'SUMPRODUCT',
    PROCV: 'VLOOKUP',
    PROCX: 'XLOOKUP',
    'ÍNDICE': 'INDEX',
    INDICE: 'INDEX',
    CORRESP: 'MATCH',
    ORDEM: 'RANK',
    'ORDEM.EQ': 'RANK',
    'RANK.EQ': 'RANK',
    DATADIF: 'DATEDIF',
    DATA: 'DATE',
    ANO: 'YEAR',
    'MÊS': 'MONTH',
    MES: 'MONTH',
    DIA: 'DAY',
    'DIA.SEMANA': 'WEEKDAY',
    AGORA: 'NOW',
    'DIATRABALHOTOTAL': 'NETWORKDAYS',
    ESQUERDA: 'LEFT',
    DIREITA: 'RIGHT',
    'SEG.TEXTO': 'MID',
    SUBSTITUIR: 'SUBSTITUTE',
    PGTO: 'PMT',
    'ARRED.PARA.CIMA': 'ROUNDUP',
    'ARRED.PARA.BAIXO': 'ROUNDDOWN'
  };

  function colName(c) {
    let s = '';
    for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    return s;
  }

  function colIndex(name) {
    let n = 0;
    for (const ch of name.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }

  function parseAddr(a) {
    const m = /^([A-Za-z]+)(\d+)$/.exec(a);
    return m ? { c: colIndex(m[1]), r: Number(m[2]) - 1 } : null;
  }

  const addr = (r, c) => colName(c) + (r + 1);

  const NUM_RE = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/;

  function parseNumber(text) {
    const t = text.trim();
    if (NUM_RE.test(t)) return Number(t.replace(',', '.'));
    if (t.endsWith('%') && NUM_RE.test(t.slice(0, -1))) return Number(t.slice(0, -1).replace(',', '.')) / 100;
    return null;
  }

  function parseLiteral(raw) {
    const n = parseNumber(raw);
    if (n !== null) return n;
    const t = raw.trim().toUpperCase();
    if (t === 'VERDADEIRO' || t === 'TRUE') return true;
    if (t === 'FALSO' || t === 'FALSE') return false;
    return raw[0] === "'" ? raw.slice(1) : raw;
  }

  // ---------- Análise léxica e sintática ----------

  function tokenize(src) {
    const out = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (ch === '"') {
        let j = i + 1;
        let s = '';
        for (;;) {
          if (j >= src.length) throw new FError('#ERRO!');
          if (src[j] === '"') {
            if (src[j + 1] === '"') {
              s += '"';
              j += 2;
              continue;
            }
            break;
          }
          s += src[j++];
        }
        out.push({ t: 'str', v: s });
        i = j + 1;
        continue;
      }
      const rest = src.slice(i);
      let m;
      if ((m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(rest))) {
        out.push({ t: 'num', v: Number(m[0]) });
      } else if ((m = /^(?:'((?:[^']|'')+)'|([A-Za-zÀ-ÿ_][A-Za-zÀ-ÿ0-9_.]*))!\$?([A-Za-z]{1,2})\$?(\d+)(?![A-Za-zÀ-ÿ0-9_.(])/.exec(rest))) {
        // Referência a outra folha: Folha2!A1 ou 'Vendas 2026'!B3
        out.push({ t: 'ref', sheet: (m[1] != null ? m[1].replace(/''/g, "'") : m[2]).toLowerCase(), c: colIndex(m[3]), r: Number(m[4]) - 1 });
      } else if ((m = /^\$?([A-Za-z]{1,2})\$?(\d+)(?![A-Za-zÀ-ÿ0-9_.(])/.exec(rest))) {
        out.push({ t: 'ref', c: colIndex(m[1]), r: Number(m[2]) - 1 });
      } else if ((m = /^[A-Za-zÀ-ÿ_][A-Za-zÀ-ÿ0-9_.]*/.exec(rest))) {
        out.push({ t: 'id', v: m[0].toUpperCase() });
      } else if ((m = /^(<=|>=|<>)/.exec(rest)) || (m = /^[-+*/^&=<>(),;:%]/.exec(rest))) {
        out.push({ t: 'op', v: m[0] });
      } else {
        throw new FError('#ERRO!');
      }
      i += m[0].length;
    }
    return out;
  }

  function parse(src) {
    const toks = tokenize(src);
    let p = 0;
    const peek = () => toks[p];
    const isOp = (v) => p < toks.length && toks[p].t === 'op' && toks[p].v === v;
    const expect = (v) => {
      if (!isOp(v)) throw new FError('#ERRO!');
      p++;
    };

    function binary(next, ops) {
      return function level() {
        let left = next();
        while (p < toks.length && toks[p].t === 'op' && ops.includes(toks[p].v)) {
          const op = toks[p++].v;
          left = { k: 'bin', op, a: left, b: next() };
        }
        return left;
      };
    }

    function primary() {
      const tok = peek();
      if (!tok) throw new FError('#ERRO!');
      p++;
      if (tok.t === 'num') return { k: 'lit', v: tok.v };
      if (tok.t === 'str') return { k: 'lit', v: tok.v };
      if (tok.t === 'ref') {
        if (isOp(':')) {
          p++;
          const to = toks[p++];
          if (!to || to.t !== 'ref' || (to.sheet && to.sheet !== tok.sheet)) throw new FError('#ERRO!');
          return { k: 'range', a: tok, b: to, sheet: tok.sheet };
        }
        return { k: 'ref', c: tok.c, r: tok.r, sheet: tok.sheet };
      }
      if (tok.t === 'id') {
        if (isOp('(')) {
          p++;
          const args = [];
          if (!isOp(')')) {
            do {
              args.push(expr());
            } while ((isOp(',') || isOp(';')) && ++p);
          }
          expect(')');
          return { k: 'call', name: Object.prototype.hasOwnProperty.call(ALIASES, tok.v) ? ALIASES[tok.v] : tok.v, args };
        }
        if (tok.v === 'VERDADEIRO' || tok.v === 'TRUE') return { k: 'lit', v: true };
        if (tok.v === 'FALSO' || tok.v === 'FALSE') return { k: 'lit', v: false };
        throw new FError('#NOME?');
      }
      if (tok.t === 'op' && tok.v === '(') {
        const inner = expr();
        expect(')');
        return inner;
      }
      throw new FError('#ERRO!');
    }

    function postfix() {
      let node = primary();
      while (isOp('%')) {
        p++;
        node = { k: 'pct', a: node };
      }
      return node;
    }

    function power() {
      const base = postfix();
      if (isOp('^')) {
        p++;
        return { k: 'bin', op: '^', a: base, b: unary() };
      }
      return base;
    }

    function unary() {
      if (isOp('-')) {
        p++;
        return { k: 'neg', a: unary() };
      }
      if (isOp('+')) {
        p++;
        return unary();
      }
      return power();
    }

    const term = binary(unary, ['*', '/']);
    const additive = binary(term, ['+', '-']);
    const concat = binary(additive, ['&']);
    const expr = binary(concat, ['=', '<>', '<', '>', '<=', '>=']);

    const ast = expr();
    if (p < toks.length) throw new FError('#ERRO!');
    return ast;
  }

  // ---------- Avaliação ----------

  function scalar(v) {
    if (Array.isArray(v)) throw new FError('#VALOR!');
    return v;
  }

  function num(v) {
    v = scalar(v);
    if (v === null) return 0;
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    const n = parseNumber(v);
    if (n !== null) return n;
    const d = dateSerial(v);
    if (d === null) throw new FError('#VALOR!');
    return d;
  }

  // Datas: número de série do Excel (dias desde 30/12/1899). Aceita números e texto dd/mm/aaaa.
  const EPOCH = Date.UTC(1899, 11, 30);
  function dateSerial(v) {
    const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:\s+(\d{1,2}):(\d{2}))?\s*$/.exec(String(v));
    if (!m) return null;
    const t = Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4] || 0), Number(m[5] || 0));
    const d = new Date(t);
    if (d.getUTCDate() !== Number(m[1])) return null;
    return (t - EPOCH) / 86400000;
  }
  function dateOf(v) {
    const n = typeof v === 'string' && dateSerial(v) !== null ? dateSerial(v) : num(v);
    return new Date(EPOCH + Math.floor(n) * 86400000);
  }
  const dateText = (d) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;

  function text(v) {
    v = scalar(v);
    if (v === null) return '';
    if (typeof v === 'boolean') return v ? 'VERDADEIRO' : 'FALSO';
    return String(v);
  }

  function truthy(v) {
    v = scalar(v);
    if (typeof v === 'string') {
      const t = v.trim().toUpperCase();
      if (t === 'VERDADEIRO' || t === 'TRUE') return true;
      if (t === 'FALSO' || t === 'FALSE') return false;
      throw new FError('#VALOR!');
    }
    return Boolean(v);
  }

  // Números de uma lista de argumentos: nos intervalos, o texto e as células vazias são ignorados.
  function nums(args) {
    const out = [];
    for (const a of args) {
      if (Array.isArray(a)) {
        for (const v of a) if (typeof v === 'number') out.push(v);
      } else if (a !== null) {
        out.push(num(a));
      }
    }
    return out;
  }

  const flat = (args) => args.flatMap((a) => (Array.isArray(a) ? a : [a]));

  function compare(a, b) {
    a = scalar(a);
    b = scalar(b);
    if (a === null) a = typeof b === 'string' ? '' : 0;
    if (b === null) b = typeof a === 'string' ? '' : 0;
    if (typeof a === 'boolean') a = a ? 1 : 0;
    if (typeof b === 'boolean') b = b ? 1 : 0;
    if (typeof a === 'string' && typeof b === 'string') {
      const x = a.toUpperCase();
      const y = b.toUpperCase();
      return x < y ? -1 : x > y ? 1 : 0;
    }
    if (typeof a === 'string') return 1;
    if (typeof b === 'string') return -1;
    return a < b ? -1 : a > b ? 1 : 0;
  }

  function round(x, digits) {
    const p = Math.pow(10, Math.trunc(digits));
    return (Math.sign(x) * Math.round((Math.abs(x) + Number.EPSILON) * p)) / p;
  }

  // Critério de SOMA.SE / CONTAR.SE: um valor, ou um operador seguido de valor (">10", "<>x").
  function criterion(c) {
    c = scalar(c);
    const m = typeof c === 'string' ? /^(<=|>=|<>|<|>|=)(.*)$/.exec(c) : null;
    const op = m ? m[1] : '=';
    const target = typeof c === 'string' ? parseLiteral(m ? m[2] : c) : c;
    return (v) => {
      if (v === null) return false;
      const sameKind = (typeof v === 'string') === (typeof target === 'string');
      if (!sameKind) return op === '<>';
      const k = compare(v, target);
      if (op === '=') return k === 0;
      if (op === '<>') return k !== 0;
      if (op === '<') return k < 0;
      if (op === '>') return k > 0;
      return op === '<=' ? k <= 0 : k >= 0;
    };
  }

  function needRange(v) {
    if (!Array.isArray(v)) throw new FError('#VALOR!');
    return v;
  }

  const FUNCS = {
    SUMIF: (a) => {
      const range = needRange(a[0]);
      const values = a.length > 2 ? needRange(a[2]) : range;
      const test = criterion(a[1]);
      let sum = 0;
      range.forEach((v, i) => {
        if (test(v) && typeof values[i] === 'number') sum += values[i];
      });
      return sum;
    },
    COUNTIF: (a) => needRange(a[0]).filter(criterion(a[1])).length,
    COUNTBLANK: (a) => needRange(a[0]).filter((v) => v === null || v === '').length,
    AVERAGEIF: (a) => {
      const range = needRange(a[0]);
      const values = a.length > 2 ? needRange(a[2]) : range;
      const test = criterion(a[1]);
      let sum = 0;
      let count = 0;
      range.forEach((v, i) => {
        if (test(v) && typeof values[i] === 'number') {
          sum += values[i];
          count++;
        }
      });
      if (!count) throw new FError('#DIV/0!');
      return sum / count;
    },
    SUMIFS: (a) => {
      if (a.length < 3 || a.length % 2 !== 1) throw new FError('#ERRO!');
      const values = needRange(a[0]);
      const conditions = [];
      for (let i = 1; i < a.length; i += 2) {
        const range = needRange(a[i]);
        if (range.length !== values.length) throw new FError('#VALOR!');
        conditions.push({ range, test: criterion(a[i + 1]) });
      }
      let sum = 0;
      for (let i = 0; i < values.length; i++) {
        if (conditions.every(({ range, test }) => test(range[i])) && typeof values[i] === 'number') sum += values[i];
      }
      return sum;
    },
    COUNTIFS: (a) => {
      if (!a.length || a.length % 2 !== 0) throw new FError('#ERRO!');
      const conditions = [];
      let length = null;
      for (let i = 0; i < a.length; i += 2) {
        const range = needRange(a[i]);
        if (length !== null && range.length !== length) throw new FError('#VALOR!');
        length = range.length;
        conditions.push({ range, test: criterion(a[i + 1]) });
      }
      let count = 0;
      for (let i = 0; i < length; i++) if (conditions.every(({ range, test }) => test(range[i]))) count++;
      return count;
    },
    SUMPRODUCT: (a) => {
      if (!a.length) throw new FError('#ERRO!');
      const arrays = a.map(needRange);
      if (arrays.some((range) => range.length !== arrays[0].length)) throw new FError('#VALOR!');
      let sum = 0;
      for (let i = 0; i < arrays[0].length; i++) {
        sum += arrays.reduce((product, range) => product * (typeof range[i] === 'number' ? range[i] : 0), 1);
      }
      return sum;
    },
    VLOOKUP: (a) => {
      const table = needRange(a[1]);
      const cols = table.cols;
      const col = Math.trunc(num(a[2]));
      if (col < 1 || col > cols) throw new FError('#REF!');
      const exact = a.length > 3 && !truthy(a[3]);
      const key = scalar(a[0]);
      let hit = -1;
      for (let r = 0; r * cols < table.length; r++) {
        const v = table[r * cols];
        if (v === null) continue;
        const k = compare(v, key);
        if (k === 0) {
          hit = r;
          break;
        }
        // Sem correspondência exata, fica a última linha abaixo do valor (tabela ordenada).
        if (!exact && k < 0) hit = r;
        else if (!exact) break;
      }
      if (hit < 0) throw new FError('#N/D');
      const out = table[hit * cols + col - 1];
      return out === null ? 0 : out;
    },
    SUM: (a) => nums(a).reduce((s, v) => s + v, 0),
    PRODUCT: (a) => nums(a).reduce((s, v) => s * v, 1),
    AVERAGE: (a) => {
      const n = nums(a);
      if (!n.length) throw new FError('#DIV/0!');
      return n.reduce((s, v) => s + v, 0) / n.length;
    },
    MIN: (a) => {
      const n = nums(a);
      return n.length ? Math.min(...n) : 0;
    },
    MAX: (a) => {
      const n = nums(a);
      return n.length ? Math.max(...n) : 0;
    },
    MEDIAN: (a) => {
      const n = nums(a).sort((x, y) => x - y);
      if (!n.length) throw new FError('#NUM!');
      const middle = Math.floor(n.length / 2);
      return n.length % 2 ? n[middle] : (n[middle - 1] + n[middle]) / 2;
    },
    MODE: (a) => {
      const counts = new Map();
      for (const value of nums(a)) counts.set(value, (counts.get(value) || 0) + 1);
      if (!counts.size) throw new FError('#N/D');
      const best = Math.max(...counts.values());
      if (best < 2) throw new FError('#N/D');
      return Math.min(...[...counts].filter(([, count]) => count === best).map(([value]) => value));
    },
    STDEV_S: (a) => deviation(a, true),
    STDEV_P: (a) => deviation(a, false),
    VAR_S: (a) => deviation(a, true, true),
    VAR_P: (a) => deviation(a, false, true),
    COUNT: (a) => flat(a).filter((v) => typeof v === 'number').length,
    COUNTA: (a) => flat(a).filter((v) => v !== null && v !== '').length,
    ROUND: (a) => round(num(a[0]), a.length > 1 ? num(a[1]) : 0),
    INT: (a) => Math.floor(num(a[0])),
    ABS: (a) => Math.abs(num(a[0])),
    SQRT: (a) => {
      const x = num(a[0]);
      if (x < 0) throw new FError('#NUM!');
      return Math.sqrt(x);
    },
    POWER: (a) => Math.pow(num(a[0]), num(a[1])),
    MOD: (a) => {
      const d = num(a[1]);
      if (d === 0) throw new FError('#DIV/0!');
      const x = num(a[0]);
      return x - d * Math.floor(x / d);
    },
    PI: () => Math.PI,
    AND: (a) => flat(a).filter((v) => v !== null).every(truthy),
    OR: (a) => flat(a).filter((v) => v !== null).some(truthy),
    NOT: (a) => !truthy(a[0]),
    CONCAT: (a) => flat(a).map(text).join(''),
    LEN: (a) => text(a[0]).length,
    UPPER: (a) => text(a[0]).toUpperCase(),
    LOWER: (a) => text(a[0]).toLowerCase(),
    TRIM: (a) => text(a[0]).trim().replace(/\s+/g, ' '),
    TODAY: () => new Date().toLocaleDateString('pt-PT'),
    NOW: () => { const d = new Date(); return d.toLocaleDateString('pt-PT') + ' ' + d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }); },
    DATE: (a) => { const d = new Date(Date.UTC(num(a[0]), num(a[1]) - 1, num(a[2]))); if (Number.isNaN(d.getTime())) throw new FError('#NUM!'); return dateText(d); },
    YEAR: (a) => dateOf(a[0]).getUTCFullYear(),
    MONTH: (a) => dateOf(a[0]).getUTCMonth() + 1,
    DAY: (a) => dateOf(a[0]).getUTCDate(),
    // Tipo 1 (por omissão): domingo = 1; tipo 2: segunda = 1.
    WEEKDAY: (a) => { const w = dateOf(a[0]).getUTCDay(); return a.length > 1 && num(a[1]) === 2 ? ((w + 6) % 7) + 1 : w + 1; },
    DATEDIF: (a) => {
      const x = dateOf(a[0]), y = dateOf(a[1]);
      if (y < x) throw new FError('#NUM!');
      const unit = text(a[2]).toUpperCase();
      let months = (y.getUTCFullYear() - x.getUTCFullYear()) * 12 + y.getUTCMonth() - x.getUTCMonth();
      if (y.getUTCDate() < x.getUTCDate()) months--;
      if (unit === 'D') return Math.round((y - x) / 86400000);
      if (unit === 'M') return months;
      if (unit === 'Y') return Math.floor(months / 12);
      if (unit === 'YM') return months % 12;
      throw new FError('#NUM!');
    },
    NETWORKDAYS: (a) => {
      let x = dateOf(a[0]), y = dateOf(a[1]);
      const sign = y < x ? -1 : 1;
      if (sign < 0) [x, y] = [y, x];
      const holidays = new Set((a.length > 2 ? flat([a[2]]) : []).filter((v) => v !== null).map((v) => +dateOf(v)));
      let n = 0;
      for (let d = +x; d <= +y && n < 100000; d += 86400000) { const w = new Date(d).getUTCDay(); if (w !== 0 && w !== 6 && !holidays.has(d)) n++; }
      return sign * n;
    },
    RANK: (a) => {
      const v = num(a[0]);
      const list = nums([needRange(a[1])]);
      if (!list.includes(v)) throw new FError('#N/D');
      const asc = a.length > 2 && num(a[2]) !== 0;
      return 1 + list.filter((x) => (asc ? x < v : x > v)).length;
    },
    MATCH: (a) => {
      const key = scalar(a[0]);
      const list = needRange(a[1]);
      const type = a.length > 2 ? num(a[2]) : 1;
      if (type === 0) { const i = list.findIndex((v) => v !== null && compare(v, key) === 0); if (i < 0) throw new FError('#N/D'); return i + 1; }
      let hit = -1;
      list.forEach((v, i) => { if (v !== null && (type > 0 ? compare(v, key) <= 0 : compare(v, key) >= 0)) hit = i; });
      if (hit < 0) throw new FError('#N/D');
      return hit + 1;
    },
    INDEX: (a) => {
      const t = needRange(a[0]);
      const cols = t.cols || 1;
      let r = Math.trunc(num(a[1]));
      let c = a.length > 2 ? Math.trunc(num(a[2])) : 1;
      if (cols > 1 && t.length === cols && a.length === 2) { c = r; r = 1; }
      const i = (r - 1) * cols + (c - 1);
      if (r < 1 || c < 1 || c > cols || i >= t.length) throw new FError('#REF!');
      return t[i] === null ? 0 : t[i];
    },
    XLOOKUP: (a) => {
      const key = scalar(a[0]);
      const look = needRange(a[1]);
      const back = needRange(a[2]);
      const i = look.findIndex((v) => v !== null && compare(v, key) === 0);
      if (i < 0) { if (a.length > 3) return scalar(a[3]); throw new FError('#N/D'); }
      return back[i] === null || back[i] === undefined ? 0 : back[i];
    },
    LEFT: (a) => text(a[0]).slice(0, a.length > 1 ? Math.max(0, num(a[1])) : 1),
    RIGHT: (a) => { const t = text(a[0]); const n = a.length > 1 ? Math.max(0, num(a[1])) : 1; return n ? t.slice(-n) : ''; },
    MID: (a) => text(a[0]).substr(Math.max(0, num(a[1]) - 1), Math.max(0, num(a[2]))),
    SUBSTITUTE: (a) => { const t = text(a[0]); const from = text(a[1]); return from ? t.split(from).join(text(a[2])) : t; },
    // Prestação constante de um empréstimo: taxa por período, n.º de períodos, valor atual.
    PMT: (a) => {
      const rate = num(a[0]), n = num(a[1]), pv = num(a[2]), fv = a.length > 3 ? num(a[3]) : 0;
      if (n === 0) throw new FError('#NUM!');
      if (rate === 0) return -(pv + fv) / n;
      const f = Math.pow(1 + rate, n);
      return -(rate * (pv * f + fv)) / (f - 1);
    },
    ROUNDUP: (a) => { const k = Math.pow(10, a.length > 1 ? num(a[1]) : 0); const x = num(a[0]); return (x < 0 ? -Math.ceil(-x * k - 1e-9) : Math.ceil(x * k - 1e-9)) / k; },
    ROUNDDOWN: (a) => { const k = Math.pow(10, a.length > 1 ? num(a[1]) : 0); const x = num(a[0]); return (x < 0 ? -Math.floor(-x * k + 1e-9) : Math.floor(x * k + 1e-9)) / k; }
  };

  function deviation(args, sample, variance = false) {
    const n = nums(args);
    if (n.length < (sample ? 2 : 1)) throw new FError('#DIV/0!');
    const mean = n.reduce((sum, value) => sum + value, 0) / n.length;
    const divisor = sample ? n.length - 1 : n.length;
    const result = n.reduce((sum, value) => sum + (value - mean) ** 2, 0) / divisor;
    return variance ? result : Math.sqrt(result);
  }

  const MIN_ARGS = { SUMIF: 2, COUNTIF: 2, COUNTBLANK: 1, AVERAGEIF: 2, SUMIFS: 3, COUNTIFS: 2, SUMPRODUCT: 1, VLOOKUP: 3, MEDIAN: 1, MODE: 1, STDEV_S: 1, STDEV_P: 1, VAR_S: 1, VAR_P: 1, ROUND: 1, INT: 1, ABS: 1, SQRT: 1, POWER: 2, MOD: 2, NOT: 1, LEN: 1, UPPER: 1, LOWER: 1, TRIM: 1, DATE: 3, YEAR: 1, MONTH: 1, DAY: 1, WEEKDAY: 1, DATEDIF: 3, NETWORKDAYS: 2, RANK: 2, MATCH: 2, INDEX: 2, XLOOKUP: 3, LEFT: 1, RIGHT: 1, MID: 3, SUBSTITUTE: 3, PMT: 3, ROUNDUP: 1, ROUNDDOWN: 1 };

  function evaluate(n, ctx) {
    switch (n.k) {
      case 'lit':
        return n.v;
      case 'ref':
        return ctx.get(n.c, n.r, n.sheet);
      case 'range': {
        const out = [];
        const r0 = Math.min(n.a.r, n.b.r);
        const r1 = Math.max(n.a.r, n.b.r);
        const c0 = Math.min(n.a.c, n.b.c);
        const c1 = Math.max(n.a.c, n.b.c);
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push(ctx.get(c, r, n.sheet));
        out.cols = c1 - c0 + 1;
        return out;
      }
      case 'neg':
        return -num(evaluate(n.a, ctx));
      case 'pct':
        return num(evaluate(n.a, ctx)) / 100;
      case 'bin': {
        const a = evaluate(n.a, ctx);
        const b = evaluate(n.b, ctx);
        switch (n.op) {
          case '+':
            return num(a) + num(b);
          case '-':
            return num(a) - num(b);
          case '*':
            return num(a) * num(b);
          case '/': {
            const d = num(b);
            if (d === 0) throw new FError('#DIV/0!');
            return num(a) / d;
          }
          case '^':
            return Math.pow(num(a), num(b));
          case '&':
            return text(a) + text(b);
          case '=':
            return compare(a, b) === 0;
          case '<>':
            return compare(a, b) !== 0;
          case '<':
            return compare(a, b) < 0;
          case '>':
            return compare(a, b) > 0;
          case '<=':
            return compare(a, b) <= 0;
          default:
            return compare(a, b) >= 0;
        }
      }
      case 'call': {
        // SE e SE.ERRO só avaliam o ramo necessário.
        if (n.name === 'IF') {
          if (n.args.length < 2) throw new FError('#ERRO!');
          const branch = truthy(evaluate(n.args[0], ctx)) ? n.args[1] : n.args[2];
          return branch ? evaluate(branch, ctx) : false;
        }
        if (n.name === 'IFERROR') {
          if (n.args.length < 2) throw new FError('#ERRO!');
          try {
            return evaluate(n.args[0], ctx);
          } catch (e) {
            if (e instanceof FError) return evaluate(n.args[1], ctx);
            throw e;
          }
        }
        const fn = Object.prototype.hasOwnProperty.call(FUNCS, n.name) ? FUNCS[n.name] : null;
        if (!fn) throw new FError('#NOME?');
        if (n.args.length < (MIN_ARGS[n.name] || 0)) throw new FError('#ERRO!');
        return fn(n.args.map((a) => evaluate(a, ctx)));
      }
      default:
        throw new FError('#ERRO!');
    }
  }

  // As fórmulas são reanalisadas a cada recálculo; guardar a árvore de cada texto evita repetir esse trabalho.
  const parsed = new Map();
  function parseCached(src) {
    let ast = parsed.get(src);
    if (ast === undefined) {
      if (parsed.size > 20000) parsed.clear();
      try {
        ast = parse(src);
      } catch (e) {
        ast = e; // os erros de sintaxe também ficam guardados
      }
      parsed.set(src, ast);
    }
    if (ast instanceof FError) throw ast;
    if (ast instanceof Error) throw new FError('#ERRO!');
    return ast;
  }

  // Calcula o valor de todas as células. Devolve um Map endereço -> valor
  // (número, texto, booleano ou FError).
  // book (opcional): { 'nome da folha em minúsculas': cells } para as referências a outras folhas.
  function compute(cells, rows = 100, cols = 26, book = null) {
    const cache = new Map();
    const visiting = new Set();

    function valueAt(sheet, a) {
      const key = sheet + '|' + a;
      if (cache.has(key)) return cache.get(key);
      const source = sheet ? book && Object.prototype.hasOwnProperty.call(book, sheet) ? book[sheet] : null : cells;
      if (!source) return new FError('#REF!');
      const cell = source[a];
      if (!cell || cell.v == null || cell.v === '') return null;
      const raw = String(cell.v);
      let val;
      if (raw[0] === '=' && raw.length > 1) {
        if (visiting.has(key) || visiting.size > 5000) return new FError('#CICLO!');
        visiting.add(key);
        try {
          val = scalar(evaluate(parseCached(raw.slice(1)), contextFor(sheet)));
          if (val === null) val = 0;
          if (typeof val === 'number' && !Number.isFinite(val)) val = new FError('#NUM!');
        } catch (e) {
          val = e instanceof FError ? e : new FError('#ERRO!');
        }
        visiting.delete(key);
      } else {
        val = parseLiteral(raw);
      }
      cache.set(key, val);
      return val;
    }

    // As referências sem folha dizem respeito à folha onde a fórmula está.
    const contexts = new Map();
    function contextFor(home) {
      if (!contexts.has(home)) {
        contexts.set(home, {
          get(c, r, sheet) {
            if (c < 0 || r < 0 || c >= cols || r >= rows) throw new FError('#REF!');
            const target = sheet != null ? sheet : home;
            if (target && !(book && Object.prototype.hasOwnProperty.call(book, target))) throw new FError('#REF!');
            const v = valueAt(target, addr(r, c));
            if (v instanceof FError) throw v;
            return v;
          }
        });
      }
      return contexts.get(home);
    }

    const out = new Map();
    for (const a of Object.keys(cells)) out.set(a, valueAt('', a));
    return out;
  }

  // Criar um formatador é caro; reutiliza-se o mesmo para todas as células.
  const GENERAL = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 10, useGrouping: false });

  function format(v) {
    if (v === null || v === undefined) return '';
    if (v instanceof FError) return v.code;
    if (typeof v === 'boolean') return v ? 'VERDADEIRO' : 'FALSO';
    if (typeof v === 'number') return GENERAL.format(v);
    return String(v);
  }

  // Desloca as referências relativas de uma fórmula (usado ao colar). Respeita $ e texto entre aspas.
  function shiftFormula(raw, dr, dc, rows = 100, cols = 26) {
    if (raw[0] !== '=') return raw;
    const REF = /(?<![A-Za-zÀ-ÿ0-9_.$])(\$?)([A-Za-z]{1,2})(\$?)(\d+)(?![A-Za-zÀ-ÿ0-9_.(])/g;
    return raw
      .split(/("(?:[^"]|"")*")/)
      .map((part, i) => {
        if (i % 2) return part;
        return part.replace(REF, (_m, absC, col, absR, row) => {
          const c = colIndex(col) + (absC ? 0 : dc);
          const r = Number(row) - 1 + (absR ? 0 : dr);
          if (c < 0 || r < 0 || c >= cols || r >= rows) return '#REF!';
          return absC + colName(c) + absR + (r + 1);
        });
      })
      .join('');
  }

  // Converte uma fórmula para a forma que o Excel guarda nos ficheiros: nomes em inglês e
  // argumentos separados por vírgulas. Devolve o texto sem o "=" inicial.
  function toExcel(raw) {
    return raw
      .slice(1)
      .split(/("(?:[^"]|"")*")/)
      .map((part, i) => {
        if (i % 2) return part;
        return part
          .replace(/[A-Za-zÀ-ÿ_][A-Za-zÀ-ÿ0-9_.]*(?=\s*\()/g, (name) => {
            const upper = name.toUpperCase();
            return Object.prototype.hasOwnProperty.call(ALIASES, upper) ? ALIASES[upper] : upper;
          })
          .replace(/;/g, ',')
          .replace(/(?<![A-Za-zÀ-ÿ0-9_.])VERDADEIRO(?![A-Za-zÀ-ÿ0-9_.(])/gi, 'TRUE')
          .replace(/(?<![A-Za-zÀ-ÿ0-9_.])FALSO(?![A-Za-zÀ-ÿ0-9_.(])/gi, 'FALSE');
      })
      .join('');
  }

  const api = { FError, colName, colIndex, parseAddr, addr, parseNumber, compute, format, shiftFormula, toExcel };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else (root.MO = root.MO || {}).Formula = api;
})(typeof window !== 'undefined' ? window : globalThis);

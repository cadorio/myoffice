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
    'ARRED.PARA.BAIXO': 'ROUNDDOWN',
    // Nomes do Excel em português (pt-PT) das funções acrescentadas na 1.35.
    'SE.S': 'IFS',
    'PARÂMETRO': 'SWITCH',
    'MÉDIA.SE.S': 'AVERAGEIFS',
    'MÁXIMO.SE.S': 'MAXIFS',
    'MÍNIMO.SE.S': 'MINIFS',
    PROCH: 'HLOOKUP',
    PROC: 'LOOKUP',
    SELECIONAR: 'CHOOSE',
    TEXTO: 'TEXT',
    VALOR: 'VALUE',
    PROCURAR: 'FIND',
    LOCALIZAR: 'SEARCH',
    MUDAR: 'REPLACE',
    REPETIR: 'REPT',
    'INICIAL.MAIÚSCULA': 'PROPER',
    UNIRTEXTO: 'TEXTJOIN',
    EXATO: 'EXACT',
    'É.CÉL.VAZIA': 'ISBLANK',
    'ÉNÚM': 'ISNUMBER',
    'É.NÚM': 'ISNUMBER',
    'É.TEXTO': 'ISTEXT',
    'É.LÓGICO': 'ISLOGICAL',
    'É.ERROS': 'ISERROR',
    'É.ERRO': 'ISERR',
    'É.NÃO.DISP': 'ISNA',
    'É.PAR': 'ISEVEN',
    'É.ÍMPAR': 'ISODD',
    SEND: 'IFNA',
    'NÃO.DISP': 'NA',
    'ARRED.EXCESSO': 'CEILING',
    'ARRED.DEFEITO': 'FLOOR',
    'ARRED.EXCESSO.MAT': 'CEILING.MATH',
    'ARRED.DEFEITO.MAT': 'FLOOR.MATH',
    TRUNCAR: 'TRUNC',
    SINAL: 'SIGN',
    'ALEATÓRIO': 'RAND',
    'ALEATÓRIOENTRE': 'RANDBETWEEN',
    MAIOR: 'LARGE',
    MENOR: 'SMALL',
    'FIMMÊS': 'EOMONTH',
    DATAM: 'EDATE',
    HORA: 'HOUR',
    MINUTO: 'MINUTE',
    SEGUNDO: 'SECOND',
    TEMPO: 'TIME',
    'DATA.VALOR': 'DATEVALUE',
    'NÚMSEMANA': 'WEEKNUM',
    'NUMSEMANAISO': 'ISOWEEKNUM',
    'NÚMSEMANAISO': 'ISOWEEKNUM',
    DIATRABALHO: 'WORKDAY',
    'FRAÇÃOANO': 'YEARFRAC',
    DIAS: 'DAYS',
    VF: 'FV',
    VA: 'PV',
    VAL: 'NPV',
    TIR: 'IRR',
    TAXA: 'RATE',
    INDIRETO: 'INDIRECT',
    DESLOCAMENTO: 'OFFSET',
    LIN: 'ROW',
    COL: 'COLUMN',
    LINS: 'ROWS',
    COLS: 'COLUMNS',
    PERCENTIL: 'PERCENTILE',
    'PERCENTIL.INC': 'PERCENTILE',
    'PERCENTILE.INC': 'PERCENTILE',
    QUARTIL: 'QUARTILE',
    'QUARTIL.INC': 'QUARTILE',
    'QUARTILE.INC': 'QUARTILE',
    FIXA: 'FIXED',
    'CARÁT': 'CHAR',
    'CÓDIGO': 'CODE',
    LIMPARB: 'CLEAN',
    'ÍMPAR': 'ODD',
    PAR: 'EVEN',
    MARRED: 'MROUND',
    SOMARQUAD: 'SUMSQ',
    'MÉDIAA': 'AVERAGEA',
    OUEXCL: 'XOR',
    'HIPERLIGAÇÃO': 'HYPERLINK',
    STDEV: 'STDEV_S',
    STDEVP: 'STDEV_P'
  };
  // Os mesmos nomes sem acentos (quem escreve «MAXIMO.SE.S» ou «INICIAL.MAIUSCULA»).
  const plain = (name) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  for (const key of Object.keys(ALIASES)) if (!(plain(key) in ALIASES)) ALIASES[plain(key)] = ALIASES[key];
  // Nome interno de uma função: tira os prefixos que o Excel grava nas funções recentes (_xlfn.IFS).
  function canonical(name) {
    const n = name.replace(/^(_XLFN\.|_XLWS\.)+/, '');
    return Object.prototype.hasOwnProperty.call(ALIASES, n) ? ALIASES[n] : n;
  }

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

  // Os mesmos endereços são analisados muitas vezes (a cada recálculo); guarda-se o resultado.
  const addrMemo = new Map();
  function parseAddr(a) {
    let hit = addrMemo.get(a);
    if (hit !== undefined) return hit && { r: hit.r, c: hit.c };
    const m = /^([A-Za-z]+)(\d+)$/.exec(a);
    hit = m ? { c: colIndex(m[1]), r: Number(m[2]) - 1 } : null;
    if (addrMemo.size > 400000) addrMemo.clear();
    addrMemo.set(a, hit);
    return hit && { r: hit.r, c: hit.c };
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
      if ((m = /^\$?(\d+):\$?(\d+)(?![0-9.])/.exec(rest))) {
        out.push({ t: 'span', c0: 0, c1: Infinity, r0: Number(m[1]) - 1, r1: Number(m[2]) - 1 });
      } else if ((m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(rest))) {
        out.push({ t: 'num', v: Number(m[0]) });
      } else if ((m = /^(?:(?:'((?:[^']|'')+)'|([A-Za-zÀ-ÿ_][A-Za-zÀ-ÿ0-9_.]*))!)?(?:\$?([A-Za-z]{1,3}):\$?([A-Za-z]{1,3})(?![A-Za-zÀ-ÿ0-9_.(!])|\$?(\d+):\$?(\d+)(?![0-9.]))/.exec(rest))) {
        // Coluna ou linha inteira: A:A, B:D, 1:1, Folha2!A:A
        const sheet = m[1] != null ? m[1].replace(/''/g, "'").toLowerCase() : m[2] != null ? m[2].toLowerCase() : undefined;
        if (m[3]) out.push({ t: 'span', sheet, c0: colIndex(m[3]), c1: colIndex(m[4]), r0: 0, r1: Infinity });
        else out.push({ t: 'span', sheet, c0: 0, c1: Infinity, r0: Number(m[5]) - 1, r1: Number(m[6]) - 1 });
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
      if (tok.t === 'span') return { k: 'range', a: { r: tok.r0, c: tok.c0 }, b: { r: tok.r1, c: tok.c1 }, sheet: tok.sheet, open: true };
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
          return { k: 'call', name: canonical(tok.v), args };
        }
        if (tok.v === 'VERDADEIRO' || tok.v === 'TRUE') return { k: 'lit', v: true };
        if (tok.v === 'FALSO' || tok.v === 'FALSE') return { k: 'lit', v: false };
        if (tok.v[0] === '#') throw new FError('#NOME?');
        return { k: 'name', v: tok.v }; // nome definido com LET (ou desconhecido: #NOME? ao calcular)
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

  // Índice valor -> primeira posição de um intervalo, para as procuras exatas (PROCV, CORRESP, PROCX).
  // Os intervalos são reutilizados durante o cálculo, por isso o índice é construído uma só vez.
  const lookupIndex = new WeakMap();
  const keyOf = (v) => (typeof v === 'string' ? 's' + v.toUpperCase() : typeof v === 'number' ? 'n' + v : typeof v === 'boolean' ? 'n' + (v ? 1 : 0) : null);
  function exactFind(list, key, step = 1, offset = 0) {
    if (list.length < 64) {
      for (let i = offset, k = 0; i < list.length; i += step, k++) if (list[i] !== null && compare(list[i], key) === 0) return k;
      return -1;
    }
    let byStep = lookupIndex.get(list);
    if (!byStep) { byStep = new Map(); lookupIndex.set(list, byStep); }
    const id = step + ':' + offset;
    let index = byStep.get(id);
    if (!index) {
      index = new Map();
      for (let i = offset, k = 0; i < list.length; i += step, k++) {
        const kk = keyOf(list[i]);
        if (kk !== null && !index.has(kk)) index.set(kk, k);
      }
      byStep.set(id, index);
    }
    const kk = keyOf(scalar(key) === null ? 0 : scalar(key));
    return kk !== null && index.has(kk) ? index.get(kk) : -1;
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
      if (exact) {
        hit = exactFind(table, key, cols, 0);
        if (hit < 0) throw new FError('#N/D');
        const found = table[hit * cols + col - 1];
        return found === null ? 0 : found;
      }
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
      if (type === 0) { const i = exactFind(list, key); if (i < 0) throw new FError('#N/D'); return i + 1; }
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
      const i = exactFind(look, key);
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
    ROUNDDOWN: (a) => { const k = Math.pow(10, a.length > 1 ? num(a[1]) : 0); const x = num(a[0]); return (x < 0 ? -Math.floor(-x * k + 1e-9) : Math.floor(x * k + 1e-9)) / k; },

    // ---------- Acrescentadas na 1.35 (compatibilidade com o Excel) ----------
    AVERAGEIFS: (a) => { const v = ifsValues(a); if (!v.length) throw new FError('#DIV/0!'); return v.reduce((x, y) => x + y, 0) / v.length; },
    MAXIFS: (a) => { const v = ifsValues(a); return v.length ? Math.max(...v) : 0; },
    MINIFS: (a) => { const v = ifsValues(a); return v.length ? Math.min(...v) : 0; },
    HLOOKUP: (a) => {
      const table = needRange(a[1]); const cols = table.cols || table.length; const rows = table.length / cols;
      const row = Math.trunc(num(a[2]));
      if (row < 1 || row > rows) throw new FError('#REF!');
      const exact = a.length > 3 && !truthy(a[3]); const key = scalar(a[0]);
      let hit = -1;
      for (let c = 0; c < cols; c++) {
        const v = table[c]; if (v === null) continue;
        const k = compare(v, key);
        if (k === 0) { hit = c; break; }
        if (!exact && k < 0) hit = c; else if (!exact) break;
      }
      if (hit < 0) throw new FError('#N/D');
      const out = table[(row - 1) * cols + hit];
      return out === null ? 0 : out;
    },
    LOOKUP: (a) => {
      const look = needRange(a[1]); const key = scalar(a[0]);
      let back = a.length > 2 ? needRange(a[2]) : look;
      let keys = look;
      // Forma de matriz: procura na primeira coluna (ou linha) e devolve a última.
      if (a.length < 3 && look.cols > 1) {
        const cols = look.cols; const rows = look.length / cols;
        if (rows >= cols) { keys = look.filter((_, i) => i % cols === 0); back = look.filter((_, i) => i % cols === cols - 1); }
        else { keys = look.slice(0, cols); back = look.slice(look.length - cols); }
      }
      let hit = -1;
      keys.forEach((v, i) => { if (v !== null && compare(v, key) <= 0) hit = i; });
      if (hit < 0) throw new FError('#N/D');
      return back[hit] === null || back[hit] === undefined ? 0 : back[hit];
    },
    TEXT: (a) => formatText(scalar(a[0]), text(a[1])),
    VALUE: (a) => { const v = scalar(a[0]); if (typeof v === 'number') return v; const t = text(v); const n = parseNumber(t.replace(/\s/g, '')); if (n !== null) return n; const d = dateSerial(t); if (d !== null) return d; throw new FError('#VALOR!'); },
    FIND: (a) => { const i = text(a[1]).indexOf(text(a[0]), a.length > 2 ? num(a[2]) - 1 : 0); if (i < 0) throw new FError('#VALOR!'); return i + 1; },
    SEARCH: (a) => {
      const pat = text(a[0]).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/~\\\*/g, '\u0001').replace(/~\?/g, '\u0002').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\u0001/g, '\\*').replace(/\u0002/g, '\\?');
      const from = a.length > 2 ? num(a[2]) - 1 : 0;
      const m = new RegExp(pat, 'i').exec(text(a[1]).slice(from));
      if (!m) throw new FError('#VALOR!');
      return m.index + from + 1;
    },
    REPLACE: (a) => { const t = text(a[0]); const at = Math.max(0, num(a[1]) - 1); return t.slice(0, at) + text(a[3]) + t.slice(at + Math.max(0, num(a[2]))); },
    REPT: (a) => { const n = Math.trunc(num(a[1])); if (n < 0 || n > 32767) throw new FError('#VALOR!'); return text(a[0]).repeat(n); },
    PROPER: (a) => text(a[0]).toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (_m, p, c) => p + c.toUpperCase()),
    TEXTJOIN: (a) => { const sep = text(a[0]); const skip = truthy(a[1]); return flat(a.slice(2)).map(text).filter((t) => !skip || t !== '').join(sep); },
    EXACT: (a) => text(a[0]) === text(a[1]),
    ISBLANK: (a) => scalar(a[0]) === null,
    ISNUMBER: (a) => typeof scalar(a[0]) === 'number',
    ISTEXT: (a) => typeof scalar(a[0]) === 'string',
    ISLOGICAL: (a) => typeof scalar(a[0]) === 'boolean',
    ISEVEN: (a) => Math.trunc(num(a[0])) % 2 === 0,
    ISODD: (a) => Math.abs(Math.trunc(num(a[0])) % 2) === 1,
    NA: () => { throw new FError('#N/D'); },
    CEILING: (a) => { const x = num(a[0]); const s = a.length > 1 ? num(a[1]) : 1; if (s === 0) return 0; if (x > 0 && s < 0) throw new FError('#NUM!'); return Math.ceil(x / s - 1e-12) * s; },
    FLOOR: (a) => { const x = num(a[0]); const s = a.length > 1 ? num(a[1]) : 1; if (s === 0) throw new FError('#DIV/0!'); if (x > 0 && s < 0) throw new FError('#NUM!'); return Math.floor(x / s + 1e-12) * s; },
    'CEILING.MATH': (a) => { const x = num(a[0]); const s = Math.abs(a.length > 1 ? num(a[1]) : 1) || 1; const away = a.length > 2 && num(a[2]) !== 0 && x < 0; return (away ? Math.floor(x / s + 1e-12) : Math.ceil(x / s - 1e-12)) * s; },
    'FLOOR.MATH': (a) => { const x = num(a[0]); const s = Math.abs(a.length > 1 ? num(a[1]) : 1) || 1; const away = a.length > 2 && num(a[2]) !== 0 && x < 0; return (away ? Math.ceil(x / s - 1e-12) : Math.floor(x / s + 1e-12)) * s; },
    TRUNC: (a) => { const k = Math.pow(10, a.length > 1 ? Math.trunc(num(a[1])) : 0); return Math.trunc(num(a[0]) * k) / k; },
    SIGN: (a) => Math.sign(num(a[0])),
    EXP: (a) => Math.exp(num(a[0])),
    LN: (a) => { const x = num(a[0]); if (x <= 0) throw new FError('#NUM!'); return Math.log(x); },
    LOG: (a) => { const x = num(a[0]); const b = a.length > 1 ? num(a[1]) : 10; if (x <= 0 || b <= 0 || b === 1) throw new FError('#NUM!'); return Math.log(x) / Math.log(b); },
    LOG10: (a) => { const x = num(a[0]); if (x <= 0) throw new FError('#NUM!'); return Math.log10(x); },
    RAND: () => Math.random(),
    RANDBETWEEN: (a) => { const lo = Math.ceil(num(a[0])); const hi = Math.floor(num(a[1])); if (hi < lo) throw new FError('#NUM!'); return lo + Math.floor(Math.random() * (hi - lo + 1)); },
    LARGE: (a) => { const n = nums([a[0]]).sort((x, y) => y - x); const k = Math.trunc(num(a[1])); if (k < 1 || k > n.length) throw new FError('#NUM!'); return n[k - 1]; },
    SMALL: (a) => { const n = nums([a[0]]).sort((x, y) => x - y); const k = Math.trunc(num(a[1])); if (k < 1 || k > n.length) throw new FError('#NUM!'); return n[k - 1]; },
    SUBTOTAL: (a) => {
      const code = Math.trunc(num(a[0])) % 100;
      const fn = { 1: 'AVERAGE', 2: 'COUNT', 3: 'COUNTA', 4: 'MAX', 5: 'MIN', 6: 'PRODUCT', 7: 'STDEV_S', 8: 'STDEV_P', 9: 'SUM', 10: 'VAR_S', 11: 'VAR_P' }[code];
      if (!fn) throw new FError('#VALOR!');
      return FUNCS[fn](a.slice(1));
    },
    EOMONTH: (a) => { const d = dateOf(a[0]); return dateText(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + Math.trunc(num(a[1])) + 1, 0))); },
    EDATE: (a) => {
      const d = dateOf(a[0]); const m = d.getUTCMonth() + Math.trunc(num(a[1]));
      const last = new Date(Date.UTC(d.getUTCFullYear(), m + 1, 0)).getUTCDate();
      return dateText(new Date(Date.UTC(d.getUTCFullYear(), m, Math.min(d.getUTCDate(), last))));
    },
    HOUR: (a) => Math.floor(dayFraction(a[0]) * 24 + 1e-9),
    MINUTE: (a) => Math.floor(dayFraction(a[0]) * 1440 + 1e-9) % 60,
    SECOND: (a) => Math.round(dayFraction(a[0]) * 86400) % 60,
    TIME: (a) => { const t = (num(a[0]) * 3600 + num(a[1]) * 60 + num(a[2])) / 86400; return t - Math.floor(t); },
    DATEVALUE: (a) => { const t = text(a[0]); const d = dateSerial(t); if (d !== null) return Math.floor(d); const m = /^\s*(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t); if (m) return (Date.UTC(+m[1], +m[2] - 1, +m[3]) - EPOCH) / 86400000; throw new FError('#VALOR!'); },
    WEEKNUM: (a) => {
      const d = dateOf(a[0]); const type = a.length > 1 ? num(a[1]) : 1;
      if (type === 21) return isoWeek(d);
      const start = type === 2 || type === 11 ? 1 : 0; // dia em que começa a semana
      const jan1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
      const offset = (jan1.getUTCDay() - start + 7) % 7;
      return Math.floor(((d - jan1) / 86400000 + offset) / 7) + 1;
    },
    ISOWEEKNUM: (a) => isoWeek(dateOf(a[0])),
    WORKDAY: (a) => {
      let d = +dateOf(a[0]); let left = Math.trunc(num(a[1])); const step = left < 0 ? -1 : 1;
      const holidays = new Set((a.length > 2 ? flat([a[2]]) : []).filter((v) => v !== null).map((v) => +dateOf(v)));
      for (let guard = 0; left !== 0 && guard < 1e6; guard++) {
        d += step * 86400000;
        const w = new Date(d).getUTCDay();
        if (w !== 0 && w !== 6 && !holidays.has(d)) left -= step;
      }
      return dateText(new Date(d));
    },
    YEARFRAC: (a) => {
      let x = dateOf(a[0]); let y = dateOf(a[1]); if (y < x) [x, y] = [y, x];
      const basis = a.length > 2 ? Math.trunc(num(a[2])) : 0;
      const days = (y - x) / 86400000;
      if (basis === 1) { const yrs = y.getUTCFullYear() - x.getUTCFullYear() + 1; let total = 0; for (let k = x.getUTCFullYear(); k <= y.getUTCFullYear(); k++) total += (k % 4 === 0 && k % 100 !== 0) || k % 400 === 0 ? 366 : 365; return days / (total / yrs); }
      if (basis === 2) return days / 360;
      if (basis === 3) return days / 365;
      let [d1, m1, y1, d2, m2, y2] = [x.getUTCDate(), x.getUTCMonth(), x.getUTCFullYear(), y.getUTCDate(), y.getUTCMonth(), y.getUTCFullYear()];
      if (basis === 4) { d1 = Math.min(d1, 30); d2 = Math.min(d2, 30); } else { if (d1 === 31) d1 = 30; if (d2 === 31 && d1 >= 30) d2 = 30; }
      return ((y2 - y1) * 360 + (m2 - m1) * 30 + (d2 - d1)) / 360;
    },
    DAYS: (a) => Math.round((dateOf(a[0]) - dateOf(a[1])) / 86400000),
    FV: (a) => { const [r, n, pmt] = [num(a[0]), num(a[1]), num(a[2])]; const pv = a.length > 3 ? num(a[3]) : 0; const t = a.length > 4 ? num(a[4]) : 0; if (r === 0) return -(pv + pmt * n); const f = Math.pow(1 + r, n); return -(pv * f + (pmt * (1 + r * t) * (f - 1)) / r); },
    PV: (a) => { const [r, n, pmt] = [num(a[0]), num(a[1]), num(a[2])]; const fv = a.length > 3 ? num(a[3]) : 0; const t = a.length > 4 ? num(a[4]) : 0; if (r === 0) return -(fv + pmt * n); const f = Math.pow(1 + r, n); return -(fv + (pmt * (1 + r * t) * (f - 1)) / r) / f; },
    NPV: (a) => { const r = num(a[0]); return nums(a.slice(1)).reduce((s, v, i) => s + v / Math.pow(1 + r, i + 1), 0); },
    IRR: (a) => { const v = nums([a[0]]); return solve((r) => v.reduce((s, x, i) => s + x / Math.pow(1 + r, i), 0), a.length > 1 ? num(a[1]) : 0.1); },
    RATE: (a) => {
      const [n, pmt, pv] = [num(a[0]), num(a[1]), num(a[2])]; const fv = a.length > 3 ? num(a[3]) : 0; const t = a.length > 4 ? num(a[4]) : 0;
      return solve((r) => (Math.abs(r) < 1e-12 ? pv + pmt * n + fv : pv * Math.pow(1 + r, n) + (pmt * (1 + r * t) * (Math.pow(1 + r, n) - 1)) / r + fv), a.length > 5 ? num(a[5]) : 0.1);
    },
    NPER: (a) => {
      const [r, pmt, pv] = [num(a[0]), num(a[1]), num(a[2])]; const fv = a.length > 3 ? num(a[3]) : 0; const t = a.length > 4 ? num(a[4]) : 0;
      if (r === 0) { if (pmt === 0) throw new FError('#NUM!'); return -(pv + fv) / pmt; }
      const k = pmt * (1 + r * t) / r; const x = (k - fv) / (k + pv);
      if (x <= 0) throw new FError('#NUM!');
      return Math.log(x) / Math.log(1 + r);
    },
    PERCENTILE: (a) => percentile(nums([a[0]]), num(a[1])),
    QUARTILE: (a) => { const q = Math.trunc(num(a[1])); if (q < 0 || q > 4) throw new FError('#NUM!'); return percentile(nums([a[0]]), q / 4); },
    CORREL: (a) => {
      const x = needRange(a[0]); const y = needRange(a[1]);
      if (x.length !== y.length) throw new FError('#N/D');
      const p = []; x.forEach((v, i) => { if (typeof v === 'number' && typeof y[i] === 'number') p.push([v, y[i]]); });
      if (p.length < 2) throw new FError('#DIV/0!');
      const mx = p.reduce((s, q) => s + q[0], 0) / p.length; const my = p.reduce((s, q) => s + q[1], 0) / p.length;
      let sxy = 0; let sxx = 0; let syy = 0;
      for (const [u, v] of p) { sxy += (u - mx) * (v - my); sxx += (u - mx) ** 2; syy += (v - my) ** 2; }
      if (!sxx || !syy) throw new FError('#DIV/0!');
      return sxy / Math.sqrt(sxx * syy);
    },
    FIXED: (a) => { const d = a.length > 1 ? Math.trunc(num(a[1])) : 2; const x = round(num(a[0]), d); return new Intl.NumberFormat('pt-PT', { minimumFractionDigits: Math.max(0, d), maximumFractionDigits: Math.max(0, d), useGrouping: !(a.length > 2 && truthy(a[2])) }).format(x); },
    CHAR: (a) => { const n = Math.trunc(num(a[0])); if (n < 1 || n > 255) throw new FError('#VALOR!'); return String.fromCharCode(n); },
    CODE: (a) => { const t = text(a[0]); if (!t) throw new FError('#VALOR!'); return t.charCodeAt(0); },
    CLEAN: (a) => text(a[0]).replace(/[\x00-\x1f]/g, ''),
    ODD: (a) => { const x = num(a[0]); const s = x < 0 ? -1 : 1; let v = Math.ceil(Math.abs(x)); if (v % 2 === 0) v++; return s * v; },
    EVEN: (a) => { const x = num(a[0]); const s = x < 0 ? -1 : 1; let v = Math.ceil(Math.abs(x)); if (v % 2) v++; return s * v; },
    MROUND: (a) => { const x = num(a[0]); const m = num(a[1]); if (m === 0) return 0; if (x * m < 0) throw new FError('#NUM!'); return round(x / m, 0) * m; },
    SUMSQ: (a) => nums(a).reduce((s, v) => s + v * v, 0),
    AVERAGEA: (a) => {
      const v = []; for (const x of a) { if (Array.isArray(x)) { for (const y of x) if (y !== null) v.push(typeof y === 'number' ? y : y === true ? 1 : 0); } else if (x !== null) v.push(num(x)); }
      if (!v.length) throw new FError('#DIV/0!');
      return v.reduce((s, y) => s + y, 0) / v.length;
    },
    XOR: (a) => flat(a).filter((v) => v !== null).filter(truthy).length % 2 === 1,
    TRUE: () => true,
    FALSE: () => false,
    HYPERLINK: (a) => (a.length > 1 ? scalar(a[1]) : text(a[0]))
  };

  // Valores de MÉDIA.SE.S / MÁXIMO.SE.S / MÍNIMO.SE.S: os números do 1.º intervalo que cumprem todas as condições.
  function ifsValues(a) {
    if (a.length < 3 || a.length % 2 !== 1) throw new FError('#ERRO!');
    const values = needRange(a[0]); const conditions = [];
    for (let i = 1; i < a.length; i += 2) {
      const range = needRange(a[i]);
      if (range.length !== values.length) throw new FError('#VALOR!');
      conditions.push({ range, test: criterion(a[i + 1]) });
    }
    return values.filter((v, i) => typeof v === 'number' && conditions.every(({ range, test }) => test(range[i])));
  }
  function dayFraction(v) {
    v = scalar(v);
    if (typeof v === 'string') {
      const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(v);
      if (m) return (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] || 0)) / 86400;
    }
    const n = num(v);
    return n - Math.floor(n);
  }
  function isoWeek(d) {
    const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
    return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
  }
  function percentile(n, p) {
    if (!n.length || p < 0 || p > 1) throw new FError('#NUM!');
    n.sort((x, y) => x - y);
    const h = (n.length - 1) * p; const lo = Math.floor(h);
    return lo + 1 < n.length ? n[lo] + (h - lo) * (n[lo + 1] - n[lo]) : n[lo];
  }
  // Raiz de f pelo método da secante (TIR, TAXA).
  function solve(f, guess) {
    let x0 = guess; let x1 = guess + 0.01; let f0 = f(x0);
    for (let i = 0; i < 100; i++) {
      const f1 = f(x1);
      if (!Number.isFinite(f1)) break;
      if (Math.abs(f1) < 1e-10) return x1;
      const x2 = x1 - (f1 * (x1 - x0)) / (f1 - f0);
      if (!Number.isFinite(x2)) break;
      x0 = x1; f0 = f1; x1 = x2;
      if (Math.abs(x1 - x0) < 1e-12) return x1;
    }
    throw new FError('#NUM!');
  }

  // TEXTO(valor; formato): os formatos mais usados de números, percentagens, datas e horas.
  const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  function formatText(v, fmt) {
    const f = fmt.replace(/\[[^\]]*\]/g, '').split(';')[0];
    if (/[dmyhsaDMYHSA]/.test(f.replace(/"[^"]*"/g, ''))) {
      let serial;
      if (typeof v === 'number') serial = v;
      else { serial = dateSerial(text(v)); if (serial === null) { const t = /(\d{1,2}):(\d{2})/.exec(text(v)); if (!t) return text(v); serial = (Number(t[1]) * 60 + Number(t[2])) / 1440; } }
      const d = new Date(EPOCH + Math.round(serial * 86400000));
      const pad = (x, n = 2) => String(x).padStart(n, '0');
      const hasTime = /h/i.test(f);
      return f.replace(/"([^"]*)"|yyyy|aaaa|yy|aa|mmmm|mmm|dddd|ddd|dd|d|hh|h|ss|s|mm|m/gi, (tok, lit, offset, all) => {
        if (lit != null) return lit;
        const t = tok.toLowerCase();
        if (t === 'yyyy' || t === 'aaaa') return String(d.getUTCFullYear());
        if (t === 'yy' || t === 'aa') return pad(d.getUTCFullYear() % 100);
        if (t === 'mmmm') return MONTHS[d.getUTCMonth()];
        if (t === 'mmm') return MONTHS[d.getUTCMonth()].slice(0, 3);
        if (t === 'dddd') return WEEKDAYS[d.getUTCDay()];
        if (t === 'ddd') return WEEKDAYS[d.getUTCDay()].slice(0, 3);
        if (t === 'dd') return pad(d.getUTCDate());
        if (t === 'd') return String(d.getUTCDate());
        if (t === 'hh') return pad(d.getUTCHours());
        if (t === 'h') return String(d.getUTCHours());
        if (t === 'ss') return pad(d.getUTCSeconds());
        if (t === 's') return String(d.getUTCSeconds());
        // "mm" depois de horas (ou antes de segundos) são minutos; senão, mês.
        const before = all.slice(0, offset).replace(/"[^"]*"/g, '');
        const minutes = hasTime && (/h[^dmy]*$/i.test(before) || /^[^dmy]*s/i.test(all.slice(offset + tok.length)));
        if (minutes) return t === 'mm' ? pad(d.getUTCMinutes()) : String(d.getUTCMinutes());
        return t === 'mm' ? pad(d.getUTCMonth() + 1) : String(d.getUTCMonth() + 1);
      });
    }
    let x = typeof v === 'number' ? v : parseNumber(text(v));
    if (x === null) return text(v);
    const pct = f.includes('%');
    if (pct) x *= 100;
    const body = f.replace(/"[^"]*"/g, '');
    const dec = /[.,]([0#]+)/.exec(body.replace(/#,##|# ##|#\.##/, '##'));
    const digits = dec ? dec[1].length : 0;
    const group = /#[,. ]##0|0[,. ]000/.test(body);
    const out = new Intl.NumberFormat('pt-PT', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: group }).format(Math.abs(x) < 1e-12 ? 0 : x);
    const prefix = (/^"([^"]*)"/.exec(f) || [])[1] || (/^([^0#.,"]+)/.exec(f) || [])[1] || '';
    const suffix = (/"([^"]*)"$/.exec(f) || [])[1] || (/[0#]([^0#.,%"]+)%?$/.exec(f) || [])[1] || '';
    return prefix + out + (pct ? '%' : '') + suffix;
  }

  function deviation(args, sample, variance = false) {
    const n = nums(args);
    if (n.length < (sample ? 2 : 1)) throw new FError('#DIV/0!');
    const mean = n.reduce((sum, value) => sum + value, 0) / n.length;
    const divisor = sample ? n.length - 1 : n.length;
    const result = n.reduce((sum, value) => sum + (value - mean) ** 2, 0) / divisor;
    return variance ? result : Math.sqrt(result);
  }

  const MIN_ARGS = { SUMIF: 2, COUNTIF: 2, COUNTBLANK: 1, AVERAGEIF: 2, SUMIFS: 3, COUNTIFS: 2, SUMPRODUCT: 1, VLOOKUP: 3, MEDIAN: 1, MODE: 1, STDEV_S: 1, STDEV_P: 1, VAR_S: 1, VAR_P: 1, ROUND: 1, INT: 1, ABS: 1, SQRT: 1, POWER: 2, MOD: 2, NOT: 1, LEN: 1, UPPER: 1, LOWER: 1, TRIM: 1, DATE: 3, YEAR: 1, MONTH: 1, DAY: 1, WEEKDAY: 1, DATEDIF: 3, NETWORKDAYS: 2, RANK: 2, MATCH: 2, INDEX: 2, XLOOKUP: 3, LEFT: 1, RIGHT: 1, MID: 3, SUBSTITUTE: 3, PMT: 3, ROUNDUP: 1, ROUNDDOWN: 1, AVERAGEIFS: 3, MAXIFS: 3, MINIFS: 3, HLOOKUP: 3, LOOKUP: 2, TEXT: 2, VALUE: 1, FIND: 2, SEARCH: 2, REPLACE: 4, REPT: 2, PROPER: 1, TEXTJOIN: 3, EXACT: 2, ISBLANK: 1, ISNUMBER: 1, ISTEXT: 1, ISLOGICAL: 1, ISEVEN: 1, ISODD: 1, CEILING: 1, FLOOR: 1, 'CEILING.MATH': 1, 'FLOOR.MATH': 1, TRUNC: 1, SIGN: 1, EXP: 1, LN: 1, LOG: 1, LOG10: 1, RANDBETWEEN: 2, LARGE: 2, SMALL: 2, SUBTOTAL: 2, EOMONTH: 2, EDATE: 2, HOUR: 1, MINUTE: 1, SECOND: 1, TIME: 3, DATEVALUE: 1, WEEKNUM: 1, ISOWEEKNUM: 1, WORKDAY: 2, YEARFRAC: 2, DAYS: 2, FV: 3, PV: 3, NPV: 2, IRR: 1, RATE: 3, NPER: 3, PERCENTILE: 2, QUARTILE: 2, CORREL: 2, FIXED: 1, CHAR: 1, CODE: 1, CLEAN: 1, ODD: 1, EVEN: 1, MROUND: 2, SUMSQ: 1, AVERAGEA: 1, XOR: 1, HYPERLINK: 1 };

  function evaluate(n, ctx) {
    switch (n.k) {
      case 'lit':
        return n.v;
      case 'ref':
        return ctx.get(n.c, n.r, n.sheet);
      case 'name': {
        if (ctx.env && Object.prototype.hasOwnProperty.call(ctx.env, n.v)) return ctx.env[n.v];
        throw new FError('#NOME?');
      }
      case 'range': {
        const out = [];
        const r0 = Math.min(n.a.r, n.b.r);
        const c0 = Math.min(n.a.c, n.b.c);
        let r1 = Math.max(n.a.r, n.b.r);
        let c1 = Math.max(n.a.c, n.b.c);
        // Colunas ou linhas inteiras: só até à última célula usada da folha.
        if (n.open) {
          const used = ctx.used ? ctx.used(n.sheet) : { rows: 1000, cols: 26 };
          r1 = Math.min(r1, Math.max(r0, used.rows - 1));
          c1 = Math.min(c1, Math.max(c0, used.cols - 1));
        }
        // O mesmo intervalo lido por várias fórmulas (PROCV numa tabela, SOMA.SE…) só é lido uma vez por cálculo.
        const key = ctx.ranges ? `${n.sheet || ''}|${r0},${c0},${r1},${c1}` : null;
        if (key && ctx.ranges.has(key)) return ctx.ranges.get(key);
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push(ctx.get(c, r, n.sheet));
        out.cols = c1 - c0 + 1;
        if (key) ctx.ranges.set(key, out);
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
        const special = SPECIAL[n.name];
        if (special) return special(n.args, ctx);
        const fn = Object.prototype.hasOwnProperty.call(FUNCS, n.name) ? FUNCS[n.name] : null;
        if (!fn) throw new FError('#NOME?');
        if (n.args.length < (MIN_ARGS[n.name] || 0)) throw new FError('#ERRO!');
        return fn(n.args.map((a) => evaluate(a, ctx)));
      }
      default:
        throw new FError('#ERRO!');
    }
  }

  // Funções que precisam dos argumentos por avaliar: só calculam o ramo necessário, apanham erros
  // ou trabalham com a própria referência (LIN, DESLOCAMENTO).
  const isErr = (e) => e instanceof FError;
  function tryEval(node, ctx) {
    try { return { v: evaluate(node, ctx) }; } catch (e) { if (isErr(e)) return { e }; throw e; }
  }
  function refBounds(node, ctx) {
    if (node && node.k === 'ref') return { r0: node.r, c0: node.c, r1: node.r, c1: node.c, sheet: node.sheet };
    if (node && node.k === 'range') {
      let r1 = Math.max(node.a.r, node.b.r); let c1 = Math.max(node.a.c, node.b.c);
      if (node.open) { const used = ctx.used ? ctx.used(node.sheet) : { rows: 1000, cols: 26 }; r1 = Math.min(r1, used.rows - 1); c1 = Math.min(c1, used.cols - 1); }
      return { r0: Math.min(node.a.r, node.b.r), c0: Math.min(node.a.c, node.b.c), r1, c1, sheet: node.sheet };
    }
    if (node && node.k === 'call' && (node.name === 'OFFSET' || node.name === 'INDIRECT')) return SPECIAL[node.name](node.args, ctx, true);
    throw new FError('#VALOR!');
  }
  function readBounds(b, ctx) {
    if (b.r0 === b.r1 && b.c0 === b.c1) return ctx.get(b.c0, b.r0, b.sheet);
    const out = [];
    for (let r = b.r0; r <= b.r1; r++) for (let c = b.c0; c <= b.c1; c++) out.push(ctx.get(c, r, b.sheet));
    out.cols = b.c1 - b.c0 + 1;
    return out;
  }
  const SPECIAL = {
    IFS: (args, ctx) => {
      for (let i = 0; i + 1 < args.length; i += 2) if (truthy(evaluate(args[i], ctx))) return evaluate(args[i + 1], ctx);
      throw new FError('#N/D');
    },
    SWITCH: (args, ctx) => {
      if (args.length < 3) throw new FError('#ERRO!');
      const v = evaluate(args[0], ctx);
      let i = 1;
      for (; i + 1 < args.length; i += 2) if (compare(v, evaluate(args[i], ctx)) === 0) return evaluate(args[i + 1], ctx);
      if (i < args.length) return evaluate(args[i], ctx);
      throw new FError('#N/D');
    },
    CHOOSE: (args, ctx) => {
      const i = Math.trunc(num(evaluate(args[0], ctx)));
      if (i < 1 || i >= args.length) throw new FError('#VALOR!');
      return evaluate(args[i], ctx);
    },
    IFNA: (args, ctx) => { const r = tryEval(args[0], ctx); if (r.e && r.e.code === '#N/D') return evaluate(args[1], ctx); if (r.e) throw r.e; return r.v; },
    ISERROR: (args, ctx) => Boolean(tryEval(args[0], ctx).e),
    ISERR: (args, ctx) => { const r = tryEval(args[0], ctx); return Boolean(r.e) && r.e.code !== '#N/D'; },
    ISNA: (args, ctx) => { const r = tryEval(args[0], ctx); return Boolean(r.e) && r.e.code === '#N/D'; },
    ROW: (args, ctx) => (args.length ? refBounds(args[0], ctx).r0 : ctx.curA ? parseAddr(ctx.curA).r : 0) + 1,
    COLUMN: (args, ctx) => (args.length ? refBounds(args[0], ctx).c0 : ctx.curA ? parseAddr(ctx.curA).c : 0) + 1,
    ROWS: (args, ctx) => { const b = refBounds(args[0], ctx); return b.r1 - b.r0 + 1; },
    COLUMNS: (args, ctx) => { const b = refBounds(args[0], ctx); return b.c1 - b.c0 + 1; },
    OFFSET: (args, ctx, asBounds) => {
      if (args.length < 3) throw new FError('#ERRO!');
      const b = refBounds(args[0], ctx);
      const dr = Math.trunc(num(evaluate(args[1], ctx))); const dc = Math.trunc(num(evaluate(args[2], ctx)));
      const h = args.length > 3 && args[3] ? Math.trunc(num(evaluate(args[3], ctx))) : b.r1 - b.r0 + 1;
      const w = args.length > 4 && args[4] ? Math.trunc(num(evaluate(args[4], ctx))) : b.c1 - b.c0 + 1;
      if (h < 1 || w < 1 || b.r0 + dr < 0 || b.c0 + dc < 0) throw new FError('#REF!');
      const out = { r0: b.r0 + dr, c0: b.c0 + dc, r1: b.r0 + dr + h - 1, c1: b.c0 + dc + w - 1, sheet: b.sheet };
      return asBounds ? out : readBounds(out, ctx);
    },
    INDIRECT: (args, ctx, asBounds) => {
      const t = text(evaluate(args[0], ctx)).trim();
      let node;
      try { node = parse(t); } catch (e) { throw new FError('#REF!'); }
      if (node.k !== 'ref' && node.k !== 'range') throw new FError('#REF!');
      const b = refBounds(node, ctx);
      return asBounds ? b : readBounds(b, ctx);
    },
    LET: (args, ctx) => {
      if (args.length < 3 || args.length % 2 === 0) throw new FError('#ERRO!');
      const env = Object.assign(Object.create(null), ctx.env || {});
      const inner = Object.create(ctx); inner.env = env;
      for (let i = 0; i + 1 < args.length; i += 2) {
        if (args[i].k !== 'name') throw new FError('#VALOR!');
        env[args[i].v] = evaluate(args[i + 1], inner);
      }
      return evaluate(args[args.length - 1], inner);
    }
  };

  // As fórmulas são reanalisadas a cada recálculo; guardar a árvore de cada texto evita repetir esse trabalho.
  const parsed = new Map();
  function parseCached(src) {
    let ast = parsed.get(src);
    if (ast === undefined) {
      if (parsed.size > 300000) parsed.clear();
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

  const literalMemo = new WeakMap();

  // Calcula o valor de todas as células. Devolve um Map endereço -> valor
  // (número, texto, booleano ou FError).
  // book (opcional): { 'nome da folha em minúsculas': cells } para as referências a outras folhas.
  function compute(cells, rows = 100, cols = 26, book = null) {
    // Um mapa de valores por folha ('' = a folha calculada), indexado pelo endereço.
    const caches = new Map();
    const visiting = new Set();

    function valueAt(sheet, a) {
      let cache = caches.get(sheet);
      if (!cache) { cache = new Map(); caches.set(sheet, cache); }
      const known = cache.get(a);
      if (known !== undefined || cache.has(a)) return known;
      const source = sheet ? book && Object.prototype.hasOwnProperty.call(book, sheet) ? book[sheet] : null : cells;
      if (!source) return new FError('#REF!');
      const cell = source[a];
      if (!cell || cell.v == null || cell.v === '') return null;
      const raw = typeof cell.v === 'string' ? cell.v : String(cell.v);
      let val;
      if (raw[0] === '=' && raw.length > 1) {
        const key = sheet + '|' + a;
        if (visiting.has(key) || visiting.size > 5000) return new FError('#CICLO!');
        visiting.add(key);
        const ctx = contextFor(sheet);
        const prev = ctx.curA;
        ctx.curA = a; // célula em cálculo (para LIN() e COL() sem argumentos)
        try {
          val = scalar(evaluate(parseCached(raw.slice(1)), ctx));
          if (val === null) val = 0;
          if (typeof val === 'number' && !Number.isFinite(val)) val = new FError('#NUM!');
        } catch (e) {
          val = e instanceof FError ? e : new FError('#ERRO!');
        }
        ctx.curA = prev;
        visiting.delete(key);
      } else {
        // O valor de um texto escrito não muda entre cálculos: guarda-se junto da célula.
        const memo = literalMemo.get(cell);
        if (memo && memo.raw === raw) val = memo.val;
        else { val = parseLiteral(raw); literalMemo.set(cell, { raw, val }); }
      }
      cache.set(a, val);
      return val;
    }

    // As referências sem folha dizem respeito à folha onde a fórmula está.
    const contexts = new Map();
    const usedCache = new Map();
    function used(sheet) {
      const key = sheet || '';
      if (!usedCache.has(key)) {
        const source = key ? book && Object.prototype.hasOwnProperty.call(book, key) ? book[key] : null : cells;
        let r = 0; let c = 0;
        for (const k of Object.keys(source || {})) { const p = parseAddr(k); if (p) { if (p.r >= r) r = p.r + 1; if (p.c >= c) c = p.c + 1; } }
        usedCache.set(key, { rows: Math.min(rows, Math.max(1, r)), cols: Math.min(cols, Math.max(1, c)) });
      }
      return usedCache.get(key);
    }
    function contextFor(home) {
      if (!contexts.has(home)) {
        contexts.set(home, {
          ranges: new Map(),
          used: (sheet) => used(sheet != null ? sheet : home),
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

  // Nomes com que o Excel grava as funções: as mais recentes levam o prefixo _xlfn.
  const EXCEL_NAME = { STDEV_S: '_xlfn.STDEV.S', STDEV_P: '_xlfn.STDEV.P', VAR_S: '_xlfn.VAR.S', VAR_P: '_xlfn.VAR.P' };
  for (const f of ['IFS', 'SWITCH', 'MAXIFS', 'MINIFS', 'TEXTJOIN', 'CONCAT', 'XLOOKUP', 'IFNA', 'DAYS', 'ISOWEEKNUM', 'CEILING.MATH', 'FLOOR.MATH', 'XOR', 'LET']) EXCEL_NAME[f] = '_xlfn.' + f;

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
            const inner = canonical(name.toUpperCase());
            return EXCEL_NAME[inner] || inner;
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

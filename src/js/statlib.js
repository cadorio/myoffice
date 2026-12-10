/* Motor estatístico do MyOffice Estatística: descritivas, testes, correlação, regressão,
   distribuições e leitura/escrita de ficheiros .sav do SPSS. Sem dependências. */
(function (root) {
  'use strict';

  // ---------- Básicos ----------
  const nums = (a) => a.filter((v) => typeof v === 'number' && Number.isFinite(v));
  const sum = (a) => a.reduce((s, v) => s + v, 0);
  const mean = (a) => (a.length ? sum(a) / a.length : NaN);
  function variance(a) {
    if (a.length < 2) return NaN;
    const m = mean(a);
    return sum(a.map((v) => (v - m) ** 2)) / (a.length - 1);
  }
  const sd = (a) => Math.sqrt(variance(a));
  const sorted = (a) => [...a].sort((x, y) => x - y);
  // Percentil como no SPSS (média ponderada em p(n+1)).
  function percentile(a, p) {
    const s = sorted(a);
    const n = s.length;
    if (!n) return NaN;
    const pos = p * (n + 1);
    if (pos <= 1) return s[0];
    if (pos >= n) return s[n - 1];
    const k = Math.floor(pos);
    return s[k - 1] + (pos - k) * (s[k] - s[k - 1]);
  }
  const median = (a) => percentile(a, 0.5);
  function mode(a) {
    const c = new Map();
    for (const v of a) c.set(v, (c.get(v) || 0) + 1);
    let best = NaN; let n = 0;
    for (const [v, k] of c) if (k > n || (k === n && v < best)) { best = v; n = k; }
    return best;
  }
  function skewness(a) {
    const n = a.length;
    if (n < 3) return { value: NaN, se: NaN };
    const m = mean(a); const s = sd(a);
    const g = (n / ((n - 1) * (n - 2))) * sum(a.map((v) => ((v - m) / s) ** 3));
    return { value: g, se: Math.sqrt((6 * n * (n - 1)) / ((n - 2) * (n + 1) * (n + 3))) };
  }
  function kurtosis(a) {
    const n = a.length;
    if (n < 4) return { value: NaN, se: NaN };
    const m = mean(a); const s = sd(a);
    const k = ((n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3))) * sum(a.map((v) => ((v - m) / s) ** 4)) - (3 * (n - 1) ** 2) / ((n - 2) * (n - 3));
    const ses = skewness(a).se;
    return { value: k, se: 2 * ses * Math.sqrt((n * n - 1) / ((n - 3) * (n + 5))) };
  }
  function describe(raw) {
    const a = nums(raw);
    const n = a.length;
    return {
      n, missing: raw.length - n, mean: mean(a), sd: sd(a), variance: variance(a), se: sd(a) / Math.sqrt(n),
      min: n ? Math.min(...a) : NaN, max: n ? Math.max(...a) : NaN, range: n ? Math.max(...a) - Math.min(...a) : NaN,
      sum: sum(a), median: median(a), mode: mode(a), q1: percentile(a, 0.25), q3: percentile(a, 0.75),
      skew: skewness(a), kurt: kurtosis(a)
    };
  }
  // Ordens médias (empates recebem a média das posições).
  function ranks(a) {
    const idx = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]);
    const r = new Array(a.length);
    for (let i = 0; i < idx.length;) {
      let j = i;
      while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[idx[k][1]] = avg;
      i = j + 1;
    }
    return r;
  }

  // ---------- Distribuições ----------
  function lgamma(x) {
    const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    let y = x; const tmp0 = x + 5.5;
    const tmp = tmp0 - (x + 0.5) * Math.log(tmp0);
    let ser = 1.000000000190015;
    for (const k of c) ser += k / ++y;
    return -tmp + Math.log((2.5066282746310005 * ser) / x);
  }
  function betacf(a, b, x) {
    const EPS = 3e-14; const FPMIN = 1e-300;
    let c = 1; let d = 1 - ((a + b) * x) / (a + 1);
    if (Math.abs(d) < FPMIN) d = FPMIN;
    d = 1 / d; let h = d;
    for (let m = 1; m <= 300; m++) {
      const m2 = 2 * m;
      let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d; h *= d * c;
      aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d;
      const del = d * c; h *= del;
      if (Math.abs(del - 1) < EPS) break;
    }
    return h;
  }
  // Beta incompleta regularizada I_x(a, b).
  function ibeta(x, a, b) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? (bt * betacf(a, b, x)) / a : 1 - (bt * betacf(b, a, 1 - x)) / b;
  }
  // Gama incompleta regularizada inferior P(a, x).
  function gammaP(a, x) {
    if (x <= 0) return 0;
    if (x < a + 1) {
      let ap = a; let s = 1 / a; let del = s;
      for (let n = 0; n < 500; n++) { ap++; del *= x / ap; s += del; if (Math.abs(del) < Math.abs(s) * 3e-15) break; }
      return s * Math.exp(-x + a * Math.log(x) - lgamma(a));
    }
    let b = x + 1 - a; let c = 1e300; let d = 1 / b; let h = d;
    for (let i = 1; i < 500; i++) {
      const an = -i * (i - a); b += 2;
      d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
      c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d; const del = d * c; h *= del;
      if (Math.abs(del - 1) < 3e-15) break;
    }
    return 1 - Math.exp(-x + a * Math.log(x) - lgamma(a)) * h;
  }
  function normCdf(z) {
    // Abramowitz–Stegun 7.1.26 melhorado através da gama incompleta.
    const p = 0.5 * gammaP(0.5, (z * z) / 2);
    return z >= 0 ? 0.5 + p : 0.5 - p;
  }
  const tTwoTail = (t, df) => (Number.isFinite(t) ? ibeta(df / (df + t * t), df / 2, 0.5) : 0);
  const fUpper = (f, d1, d2) => (f > 0 ? ibeta(d2 / (d2 + d1 * f), d2 / 2, d1 / 2) : 1);
  const chiUpper = (x, df) => (x > 0 ? 1 - gammaP(df / 2, x / 2) : 1);
  // Valor crítico t para intervalos de confiança (bisseção).
  function tCrit(df, conf = 0.95) {
    const target = 1 - conf;
    let lo = 0; let hi = 1000;
    for (let i = 0; i < 200; i++) {
      const mid = (lo + hi) / 2;
      if (tTwoTail(mid, df) > target) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  // ---------- Testes ----------
  function oneSampleT(raw, mu = 0, conf = 0.95) {
    const a = nums(raw); const n = a.length; const m = mean(a); const se = sd(a) / Math.sqrt(n);
    const t = (m - mu) / se; const df = n - 1; const tc = tCrit(df, conf);
    return { n, mean: m, sd: sd(a), se, t, df, p: tTwoTail(t, df), diff: m - mu, lo: m - mu - tc * se, hi: m - mu + tc * se };
  }
  function anova1(groups) {
    const gs = groups.map(nums).filter((g) => g.length);
    const all = gs.flat(); const gm = mean(all); const k = gs.length; const N = all.length;
    const ssb = sum(gs.map((g) => g.length * (mean(g) - gm) ** 2));
    const ssw = sum(gs.map((g) => { const m = mean(g); return sum(g.map((v) => (v - m) ** 2)); }));
    const dfb = k - 1; const dfw = N - k;
    const F = ssb / dfb / (ssw / dfw);
    return { ssb, ssw, sst: ssb + ssw, dfb, dfw, msb: ssb / dfb, msw: ssw / dfw, F, p: fUpper(F, dfb, dfw), eta2: ssb / (ssb + ssw), groups: gs.map((g) => ({ n: g.length, mean: mean(g), sd: sd(g) })) };
  }
  // Teste de Levene (desvios absolutos à média, como o SPSS).
  function levene(groups) {
    const gs = groups.map(nums);
    const r = anova1(gs.map((g) => { const m = mean(g); return g.map((v) => Math.abs(v - m)); }));
    return { F: r.F, df1: r.dfb, df2: r.dfw, p: r.p };
  }
  function indepT(rawA, rawB, conf = 0.95) {
    const a = nums(rawA); const b = nums(rawB);
    const n1 = a.length; const n2 = b.length; const m1 = mean(a); const m2 = mean(b); const v1 = variance(a); const v2 = variance(b);
    const diff = m1 - m2;
    const sp = ((n1 - 1) * v1 + (n2 - 1) * v2) / (n1 + n2 - 2);
    const seP = Math.sqrt(sp * (1 / n1 + 1 / n2)); const dfP = n1 + n2 - 2; const tP = diff / seP;
    const seW = Math.sqrt(v1 / n1 + v2 / n2);
    const dfW = (v1 / n1 + v2 / n2) ** 2 / ((v1 / n1) ** 2 / (n1 - 1) + (v2 / n2) ** 2 / (n2 - 1));
    const tW = diff / seW;
    const cP = tCrit(dfP, conf); const cW = tCrit(dfW, conf);
    return {
      groups: [{ n: n1, mean: m1, sd: Math.sqrt(v1), se: Math.sqrt(v1 / n1) }, { n: n2, mean: m2, sd: Math.sqrt(v2), se: Math.sqrt(v2 / n2) }],
      levene: levene([a, b]),
      pooled: { t: tP, df: dfP, p: tTwoTail(tP, dfP), diff, se: seP, lo: diff - cP * seP, hi: diff + cP * seP },
      welch: { t: tW, df: dfW, p: tTwoTail(tW, dfW), diff, se: seW, lo: diff - cW * seW, hi: diff + cW * seW },
      d: diff / Math.sqrt(sp)
    };
  }
  function pairedT(rawA, rawB, conf = 0.95) {
    const d = []; const a = []; const b = [];
    for (let i = 0; i < Math.min(rawA.length, rawB.length); i++) {
      if (typeof rawA[i] === 'number' && typeof rawB[i] === 'number' && Number.isFinite(rawA[i]) && Number.isFinite(rawB[i])) { a.push(rawA[i]); b.push(rawB[i]); d.push(rawA[i] - rawB[i]); }
    }
    const r = oneSampleT(d, 0, conf);
    return { ...r, meanA: mean(a), meanB: mean(b), sdA: sd(a), sdB: sd(b), r: pearson(a, b).r };
  }
  function pairs(x, y) {
    const a = []; const b = [];
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      if (typeof x[i] === 'number' && typeof y[i] === 'number' && Number.isFinite(x[i]) && Number.isFinite(y[i])) { a.push(x[i]); b.push(y[i]); }
    }
    return [a, b];
  }
  function pearson(x, y) {
    const [a, b] = pairs(x, y); const n = a.length;
    const ma = mean(a); const mb = mean(b);
    let sxy = 0; let sxx = 0; let syy = 0;
    for (let i = 0; i < n; i++) { sxy += (a[i] - ma) * (b[i] - mb); sxx += (a[i] - ma) ** 2; syy += (b[i] - mb) ** 2; }
    const r = sxy / Math.sqrt(sxx * syy);
    const t = r * Math.sqrt((n - 2) / Math.max(1e-300, 1 - r * r));
    return { r, n, p: n > 2 ? (Math.abs(r) >= 1 ? 0 : tTwoTail(t, n - 2)) : NaN };
  }
  function spearman(x, y) {
    const [a, b] = pairs(x, y);
    return pearson(ranks(a), ranks(b));
  }
  // Tabela de contingência com qui-quadrado de Pearson e V de Cramér.
  function crosstab(rowVals, colVals) {
    const rows = []; const cols = []; const cell = new Map();
    for (let i = 0; i < Math.min(rowVals.length, colVals.length); i++) {
      const r = rowVals[i]; const c = colVals[i];
      if (r == null || r === '' || c == null || c === '' || Number.isNaN(r) || Number.isNaN(c)) continue;
      if (!rows.includes(r)) rows.push(r);
      if (!cols.includes(c)) cols.push(c);
      const k = rows.indexOf(r) + ':' + cols.indexOf(c);
      cell.set(k, (cell.get(k) || 0) + 1);
    }
    const ord = (arr) => [...arr].sort((p, q) => (typeof p === 'number' && typeof q === 'number' ? p - q : String(p).localeCompare(String(q), 'pt')));
    const R = ord(rows); const C = ord(cols);
    const counts = R.map((r) => C.map((c) => cell.get(rows.indexOf(r) + ':' + cols.indexOf(c)) || 0));
    const rowT = counts.map(sum); const colT = C.map((_, j) => sum(counts.map((row) => row[j]))); const N = sum(rowT);
    let chi = 0; let low = 0;
    const expected = counts.map((row, i) => row.map((o, j) => {
      const e = (rowT[i] * colT[j]) / N;
      if (e < 5) low++;
      chi += e ? (o - e) ** 2 / e : 0;
      return e;
    }));
    const df = (R.length - 1) * (C.length - 1);
    return { rows: R, cols: C, counts, expected, rowT, colT, N, chi2: chi, df, p: df > 0 ? chiUpper(chi, df) : NaN, cramerV: Math.sqrt(chi / (N * Math.max(1, Math.min(R.length, C.length) - 1))), lowExpected: low, cells: R.length * C.length };
  }
  function frequencies(raw) {
    const c = new Map(); let missing = 0;
    for (const v of raw) {
      if (v == null || v === '' || (typeof v === 'number' && !Number.isFinite(v))) { missing++; continue; }
      c.set(v, (c.get(v) || 0) + 1);
    }
    const keys = [...c.keys()].sort((p, q) => (typeof p === 'number' && typeof q === 'number' ? p - q : String(p).localeCompare(String(q), 'pt')));
    const valid = raw.length - missing; let cum = 0;
    return { total: raw.length, valid, missing, rows: keys.map((k) => { const n = c.get(k); cum += n; return { value: k, n, pct: (100 * n) / raw.length, valid: (100 * n) / valid, cum: (100 * cum) / valid }; }) };
  }
  // Mann-Whitney U com aproximação normal e correção para empates.
  function mannWhitney(rawA, rawB) {
    const a = nums(rawA); const b = nums(rawB); const n1 = a.length; const n2 = b.length; const N = n1 + n2;
    const r = ranks([...a, ...b]);
    const R1 = sum(r.slice(0, n1)); const R2 = sum(r.slice(n1));
    const U1 = R1 - (n1 * (n1 + 1)) / 2; const U = Math.min(U1, n1 * n2 - U1);
    const tie = new Map(); for (const v of r) tie.set(v, (tie.get(v) || 0) + 1);
    const T = sum([...tie.values()].map((t) => t ** 3 - t));
    const sigma = Math.sqrt(((n1 * n2) / (N * (N - 1))) * ((N ** 3 - N) / 12 - T / 12));
    const z = (U - (n1 * n2) / 2) / sigma;
    return { n1, n2, meanRank1: R1 / n1, meanRank2: R2 / n2, sumRank1: R1, sumRank2: R2, U, W: n1 <= n2 ? R1 : R2, z, p: 2 * normCdf(-Math.abs(z)) };
  }
  // Regressão linear (mínimos quadrados) com várias variáveis independentes.
  function invert(m) {
    const n = m.length; const a = m.map((row, i) => [...row, ...row.map((_, j) => (i === j ? 1 : 0))]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
      if (Math.abs(a[p][c]) < 1e-12) return null;
      [a[c], a[p]] = [a[p], a[c]];
      const d = a[c][c]; for (let j = 0; j < 2 * n; j++) a[c][j] /= d;
      for (let r = 0; r < n; r++) if (r !== c) { const f = a[r][c]; if (f) for (let j = 0; j < 2 * n; j++) a[r][j] -= f * a[c][j]; }
    }
    return a.map((row) => row.slice(n));
  }
  function regression(yRaw, xsRaw) {
    const rows = [];
    for (let i = 0; i < yRaw.length; i++) {
      const vals = [yRaw[i], ...xsRaw.map((x) => x[i])];
      if (vals.every((v) => typeof v === 'number' && Number.isFinite(v))) rows.push(vals);
    }
    const n = rows.length; const k = xsRaw.length; const p = k + 1;
    if (n <= p) return null;
    const X = rows.map((r) => [1, ...r.slice(1)]); const y = rows.map((r) => r[0]);
    const XtX = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => sum(X.map((r) => r[i] * r[j]))));
    const inv = invert(XtX);
    if (!inv) return null;
    const Xty = Array.from({ length: p }, (_, i) => sum(X.map((r, t) => r[i] * y[t])));
    const b = inv.map((row) => sum(row.map((v, j) => v * Xty[j])));
    const fit = X.map((r) => sum(r.map((v, j) => v * b[j])));
    const my = mean(y);
    const sse = sum(y.map((v, i) => (v - fit[i]) ** 2)); const sst = sum(y.map((v) => (v - my) ** 2)); const ssr = sst - sse;
    const dfr = k; const dfe = n - p; const mse = sse / dfe;
    const F = ssr / dfr / mse; const r2 = ssr / sst;
    const sy = sd(y);
    const coef = b.map((v, j) => {
      const se = Math.sqrt(mse * inv[j][j]); const t = v / se;
      return { b: v, se, t, p: tTwoTail(t, dfe), beta: j ? (v * sd(X.map((r) => r[j]))) / sy : null };
    });
    return { n, k, r: Math.sqrt(r2), r2, adjR2: 1 - ((1 - r2) * (n - 1)) / dfe, seEst: Math.sqrt(mse), ssr, sse, sst, dfr, dfe, F, p: fUpper(F, dfr, dfe), coef, residuals: y.map((v, i) => v - fit[i]), fitted: fit };
  }
  // Histograma com classes "bonitas".
  function bins(raw, wanted) {
    const a = nums(raw); if (!a.length) return [];
    let lo = Math.min(...a); let hi = Math.max(...a);
    if (lo === hi) { lo -= 0.5; hi += 0.5; }
    const k = wanted || Math.max(5, Math.min(20, Math.ceil(Math.log2(a.length) + 1)));
    const raw0 = (hi - lo) / k; const mag = 10 ** Math.floor(Math.log10(raw0));
    const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw0);
    const start = Math.floor(lo / step) * step;
    const out = [];
    for (let x = start; x <= hi + 1e-9; x += step) out.push({ from: x, to: x + step, n: 0 });
    for (const v of a) { const i = Math.min(out.length - 1, Math.floor((v - start) / step)); out[i].n++; }
    return out;
  }

  // ---------- Ficheiros .sav (SPSS) ----------
  const SYSMIS = -Number.MAX_VALUE;
  function readSav(bytes) {
    const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const magic = String.fromCharCode(...buf.slice(0, 4));
    if (magic !== '$FL2' && magic !== '$FL3') throw new Error('Não é um ficheiro .sav');
    const le = dv.getInt32(64, true) === 2 || dv.getInt32(64, true) === 3;
    let pos = 0;
    const i32 = () => { const v = dv.getInt32(pos, le); pos += 4; return v; };
    const f64 = () => { const v = dv.getFloat64(pos, le); pos += 8; return v; };
    const raw = (n) => { const v = buf.subarray(pos, pos + n); pos += n; return v; };
    pos = 72;
    const compression = i32(); i32(); /* peso */ const ncases = i32(); const bias = f64();
    pos = 176;
    let decoder = new TextDecoder('windows-1252');
    const pending = [];
    const str = (b) => decoder.decode(b).replace(/[\s\0]+$/, '');
    const slots = []; // um por bloco de 8 bytes
    const vars = [];
    const valueLabels = [];
    let longNames = null; let veryLong = null;
    for (;;) {
      if (pos >= buf.length) throw new Error('Ficheiro .sav incompleto');
      const rec = i32();
      if (rec === 2) {
        const type = i32(); const hasLabel = i32(); const nMiss = i32(); i32(); i32();
        const name = raw(8);
        let label = null;
        if (hasLabel) { const len = i32(); label = raw(len); pos += (4 - (len % 4)) % 4; }
        const missing = []; for (let i = 0; i < Math.abs(nMiss); i++) missing.push(raw(8));
        if (type === -1) { slots.push({ cont: true }); continue; }
        const v = { name, label, type, nMiss, missing, slot: slots.length };
        vars.push(v); slots.push({ v });
      } else if (rec === 3) {
        const n = i32(); const labels = [];
        for (let i = 0; i < n; i++) {
          const val = raw(8); const len = buf[pos]; pos += 1;
          const lab = raw(len); pos += (8 - ((len + 1) % 8)) % 8;
          labels.push([val, lab]);
        }
        if (i32() !== 4) throw new Error('Ficheiro .sav inválido');
        const count = i32(); const idx = []; for (let i = 0; i < count; i++) idx.push(i32() - 1);
        valueLabels.push({ labels, idx });
      } else if (rec === 6) {
        pos += i32() * 80;
      } else if (rec === 7) {
        const sub = i32(); const size = i32(); const count = i32(); const data = raw(size * count);
        if (sub === 20) {
          const enc = new TextDecoder('ascii').decode(data).trim().toLowerCase();
          try { decoder = new TextDecoder(enc === 'utf-8' || enc === 'utf8' ? 'utf-8' : enc); } catch { /* mantém */ }
        } else if (sub === 13) longNames = data;
        else if (sub === 14) veryLong = data;
        else pending.push(sub);
      } else if (rec === 999) {
        i32(); break;
      } else throw new Error('Registo desconhecido no .sav');
    }
    const width = slots.length;
    // Nomes longos e cadeias muito longas.
    const shortName = (v) => str(v.name).trim();
    const longMap = new Map();
    if (longNames) for (const pair of str(longNames).split('\t')) { const [s, l] = pair.split('='); if (s && l) longMap.set(s.trim().toUpperCase(), l.trim()); }
    const vlsMap = new Map();
    if (veryLong) for (const pair of str(veryLong).split(/\0?\t/)) { const [s, l] = pair.split('='); if (s && l) vlsMap.set(s.trim().toUpperCase(), parseInt(l, 10)); }
    const missVal = (v, b) => {
      const d = new DataView(b.buffer, b.byteOffset, 8);
      return v.type === 0 ? d.getFloat64(0, le) : str(b);
    };
    // Dados.
    const cells = [];
    const rowsRaw = [];
    if (compression === 0) {
      for (let c = 0; (ncases < 0 || c < ncases) && pos + width * 8 <= buf.length; c++) {
        const row = []; for (let s = 0; s < width; s++) row.push(raw(8)); rowsRaw.push(row);
      }
    } else if (compression === 1) {
      let cmd = []; let row = [];
      outer: for (;;) {
        if (!cmd.length) { if (pos + 8 > buf.length) break; cmd = [...raw(8)]; }
        const code = cmd.shift();
        let cell;
        if (code === 0) continue;
        if (code === 252) break outer;
        if (code === 253) { if (pos + 8 > buf.length) break; cell = raw(8); }
        else if (code === 254) cell = new Uint8Array(8).fill(32);
        else if (code === 255) { cell = new Uint8Array(8); new DataView(cell.buffer).setFloat64(0, SYSMIS, le); }
        else { cell = new Uint8Array(8); new DataView(cell.buffer).setFloat64(0, code - bias, le); }
        row.push(cell);
        if (row.length === width) { rowsRaw.push(row); row = []; if (ncases >= 0 && rowsRaw.length >= ncases) break; }
      }
    } else throw new Error('Este .sav usa compressão ZLIB (.zsav), que ainda não é suportada. Guarde-o sem compressão ou com compressão normal.');
    // Variáveis finais (junta segmentos de cadeias muito longas).
    const out = [];
    for (let i = 0; i < vars.length; i++) {
      const v = vars[i]; const sn = shortName(v);
      const total = vlsMap.get(sn.toUpperCase());
      const segs = [v];
      if (total) { let left = total - 255; while (left > 0 && vars[i + 1]) { segs.push(vars[++i]); left -= 252; } }
      out.push({ v, segs, name: longMap.get(sn.toUpperCase()) || sn, label: v.label ? str(v.label) : '', str: v.type > 0 });
    }
    for (const row of rowsRaw) {
      cells.push(out.map((o) => {
        if (!o.str) { const d = new DataView(row[o.v.slot].buffer, row[o.v.slot].byteOffset, 8).getFloat64(0, le); return d <= SYSMIS * 0.999999 ? null : d; }
        const parts = [];
        for (const sg of o.segs) { const w = Math.ceil(sg.type / 8); for (let k = 0; k < w; k++) parts.push(row[sg.slot + k]); }
        const total = new Uint8Array(parts.length * 8); parts.forEach((p, k) => total.set(p, k * 8));
        return str(total);
      }));
    }
    const vlBySlot = new Map();
    for (const g of valueLabels) for (const ix of g.idx) vlBySlot.set(ix, g.labels);
    const variables = out.map((o) => {
      const labs = vlBySlot.get(o.v.slot) || [];
      const values = {};
      for (const [val, lab] of labs) {
        const key = o.str ? str(val) : String(new DataView(val.buffer, val.byteOffset, 8).getFloat64(0, le));
        values[key] = str(lab);
      }
      const missing = o.v.nMiss > 0 ? o.v.missing.map((b) => missVal(o.v, b)) : [];
      return { name: o.name, label: o.label, type: o.str ? 'str' : 'num', values, missing };
    });
    return { variables, rows: cells };
  }

  // Escreve .sav sem compressão (lido pelo SPSS, PSPP, R e Python).
  function writeSav(variables, rows) {
    const chunks = []; const enc = new TextEncoder();
    let le = true;
    const i32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, v, le); chunks.push(b); };
    const f64 = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, le); chunks.push(b); };
    const fixed = (s, n, padByte = 32) => { const b = new Uint8Array(n).fill(padByte); b.set(enc.encode(s).slice(0, n)); chunks.push(b); return b; };
    const shortNames = []; const used = new Set();
    variables.forEach((v, i) => {
      let base = String(v.name || 'V' + (i + 1)).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9_.@#$]/g, '_').toUpperCase();
      if (!/^[A-Z@]/.test(base)) base = 'V' + base;
      base = base.slice(0, 8);
      let s = base; let k = 1;
      while (used.has(s)) s = base.slice(0, 8 - String(k).length) + k++;
      used.add(s); shortNames.push(s);
    });
    const widths = variables.map((v, i) => (v.type === 'str' ? Math.min(255, Math.max(1, ...rows.map((r) => enc.encode(String(r[i] ?? '')).length), 8)) : 0));
    const slotsOf = (w) => (w ? Math.ceil(w / 8) : 1);
    const caseSize = widths.reduce((s, w) => s + slotsOf(w), 0);
    fixed('$FL2', 4); fixed('@(#) SPSS DATA FILE MyOffice Estatística', 60);
    i32(2); i32(caseSize); i32(0); i32(0); i32(rows.length); f64(100);
    const d = new Date(); const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
    fixed(`${String(d.getDate()).padStart(2, '0')} ${mon} ${String(d.getFullYear()).slice(2)}`, 9);
    fixed(d.toTimeString().slice(0, 8), 8); fixed('', 64); fixed('', 3, 0);
    let slot = 0; const slotOfVar = [];
    variables.forEach((v, i) => {
      const w = widths[i]; slotOfVar.push(slot);
      const fmt = w ? (1 << 16) | (w << 8) : (5 << 16) | (8 << 8) | Math.min(16, v.decimals ?? 2);
      i32(2); i32(w); const label = enc.encode(v.label || ''); i32(label.length ? 1 : 0); i32(0); i32(fmt); i32(fmt); fixed(shortNames[i], 8);
      if (label.length) { const L = Math.min(label.length, 255); i32(L); const p = new Uint8Array(Math.ceil(L / 4) * 4).fill(32); p.set(label.slice(0, L)); chunks.push(p); }
      for (let k = 1; k < slotsOf(w); k++) { i32(2); i32(-1); i32(0); i32(0); i32(0); i32(0); fixed('', 8); }
      slot += slotsOf(w);
    });
    variables.forEach((v, i) => {
      const labs = Object.entries(v.values || {});
      if (!labs.length || (v.type === 'str' && widths[i] > 8)) return;
      i32(3); i32(labs.length);
      for (const [val, lab] of labs) {
        if (v.type === 'str') fixed(val, 8); else f64(Number(val));
        const b = enc.encode(lab).slice(0, 120);
        const total = Math.ceil((b.length + 1) / 8) * 8; const p = new Uint8Array(total).fill(32); p[0] = b.length; p.set(b, 1); chunks.push(p);
      }
      i32(4); i32(1); i32(slotOfVar[i] + 1);
    });
    // Informação da máquina (codificação 65001 = UTF-8) e nomes longos.
    i32(7); i32(3); i32(4); i32(8); [1, 0, 0, -1, 1, 1, 2, 65001].forEach((v) => i32(v));
    i32(7); i32(4); i32(8); i32(3); f64(SYSMIS); f64(Number.MAX_VALUE); f64(-Number.MAX_VALUE * 0.9999999999999999);
    const ln = enc.encode(variables.map((v, i) => shortNames[i] + '=' + String(v.name || shortNames[i]).slice(0, 64)).join('\t'));
    i32(7); i32(13); i32(1); i32(ln.length); chunks.push(ln);
    const encName = enc.encode('UTF-8'); i32(7); i32(20); i32(1); i32(encName.length); chunks.push(encName);
    i32(999); i32(0);
    for (const r of rows) {
      variables.forEach((v, i) => {
        if (v.type === 'str') { const w = slotsOf(widths[i]) * 8; const b = new Uint8Array(w).fill(32); b.set(enc.encode(String(r[i] ?? '')).slice(0, widths[i])); chunks.push(b); }
        else f64(typeof r[i] === 'number' && Number.isFinite(r[i]) ? r[i] : SYSMIS);
      });
    }
    const total = chunks.reduce((s, c) => s + c.length, 0); const out = new Uint8Array(total); let o = 0;
    for (const c of chunks) { out.set(c, o); o += c.length; }
    le = true;
    return out;
  }

  const api = { nums, sum, mean, variance, sd, median, percentile, mode, skewness, kurtosis, describe, ranks, lgamma, ibeta, gammaP, normCdf, tTwoTail, fUpper, chiUpper, tCrit, oneSampleT, indepT, pairedT, levene, anova1, pearson, spearman, crosstab, frequencies, mannWhitney, regression, bins, readSav, writeSav };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) { root.MO = root.MO || {}; root.MO.Stat = api; }
})(typeof window !== 'undefined' ? window : null);

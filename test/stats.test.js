'use strict';
// MyOffice Estatística: resultados comparados com o SciPy e leitura/escrita de ficheiros .sav do SPSS.
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const S = require('../src/js/statlib.js');

// Valores de referência calculados com scipy.stats e numpy (ver os dados abaixo).
const REF = {"skew": 0.3044782409198375, "kurt": -1.127137913397979, "t1": [1.3869415137921381, 0.1988442962152038], "tp": [3.6956615807439177, 0.001960244499465553], "tw": [3.81832238906847, 0.0015183352630738268], "lev": [1.3429544801543334, 0.2635177836984007], "tr": [2.885914399693308, 0.023452645096772567], "anova": [24.409826547644947, 3.323050068242812e-06], "pear": [0.17946832942189278, 0.6198153258233241], "spear": [0.16413449679361747, 0.6504731396988412], "chi": [12.773634453781513, 0.0016836062195280557, 2], "mw": [8.0, 0.004465257872326401], "reg": [[0.04169554942891691, 2.0151988972036223, -0.0156853091768413], [0.15574997396220003, 0.02057037707024978, 0.023428294207002404], 0.9992929217987092], "regF": [4946.4475356624525, 9.400177831912701e-12], "tcrit": 2.262157162798205, "q1": 12.174999999999999};
const a = [12.1, 14.3, 11.8, 15.2, 13.9, 12.7, 16.1, 13.3, 14.8, 12.2];
const b = [10.2, 11.9, 12.5, 10.8, 11.1, 13.0, 9.8, 11.4];
const c = [15.1, 16.2, 14.8, 17.0, 15.9, 16.4];
const x = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const y = [2.1, 3.9, 6.2, 7.8, 10.1, 12.2, 13.8, 16.1, 18.0, 20.3];
const z = [5, 3, 6, 2, 7, 1, 8, 4, 9, 3];
const near = (got, exp, msg) => {
  const g = [got].flat(2); const e = [exp].flat(2);
  e.forEach((v, i) => assert.ok(Math.abs(v - g[i]) <= 1e-6 * Math.max(1, Math.abs(v)), `${msg}[${i}]: ${g[i]} ≠ ${v}`));
};

const it = S.indepT(a, b);
const rg = S.regression(y, [x, z]);
const rows = [];
for (const [r, cc, n] of [[0, 0, 10], [0, 1, 20], [0, 2, 5], [1, 0, 15], [1, 1, 5], [1, 2, 12]]) for (let i = 0; i < n; i++) rows.push([r, cc]);
const ct = S.crosstab(rows.map((r) => r[0]), rows.map((r) => r[1]));
const o1 = S.oneSampleT(a, 13); const tr = S.pairedT(a.slice(0, 8), b); const an = S.anova1([a, b, c]); const mw = S.mannWhitney(a, b);
near(S.skewness(a).value, REF.skew, 'assimetria');
near(S.kurtosis(a).value, REF.kurt, 'curtose');
near([o1.t, o1.p], REF.t1, 't uma amostra');
near([it.pooled.t, it.pooled.p], REF.tp, 't independentes');
near([it.welch.t, it.welch.p], REF.tw, 't de Welch');
near([it.levene.F, it.levene.p], REF.lev, 'Levene');
near([tr.t, tr.p], REF.tr, 't emparelhadas');
near([an.F, an.p], REF.anova, 'ANOVA');
near([S.pearson(x, z).r, S.pearson(x, z).p], REF.pear, 'Pearson');
near([S.spearman(x, z).r, S.spearman(x, z).p], REF.spear, 'Spearman');
near([ct.chi2, ct.p, ct.df], REF.chi, 'qui-quadrado');
near([mw.U, mw.p], REF.mw, 'Mann-Whitney');
near([rg.coef.map((k) => k.b), rg.coef.map((k) => k.se), rg.r2], REF.reg, 'regressão');
near([rg.F, rg.p], REF.regF, 'regressão F');
near(S.tCrit(9), REF.tcrit, 't crítico');
near(S.percentile(a, 0.25), REF.q1, 'quartil');

// Descritivas e frequências com valores em falta.
const d = S.describe([1, 2, 3, null, 4]);
assert.equal(d.n, 4); assert.equal(d.missing, 1); assert.equal(d.mean, 2.5); assert.equal(d.median, 2.5);
const f = S.frequencies([1, 1, 2, null, '']);
assert.deepEqual(f.rows.map((r) => [r.value, r.n]), [[1, 2], [2, 1]]);
assert.equal(f.missing, 2);
assert.equal(S.regression([1, 2], [[1, 2]]), null);

// Ficheiros .sav: gerados pelo ReadStat (com e sem compressão), com rótulos, texto em UTF-8 e valores em falta.
for (const name of ['teste.sav', 'teste-sem-compressao.sav']) {
  const sav = S.readSav(fs.readFileSync(path.join(__dirname, 'fixtures', name)));
  assert.deepEqual(sav.variables.map((v) => [v.name, v.label, v.type]), [['idade', 'Idade (anos)', 'num'], ['sexo', 'Sexo', 'num'], ['cidade', 'Cidade', 'str'], ['satisfacao_global_longa', 'Satisfação global', 'num']], name);
  assert.deepEqual(sav.variables[1].values, { 1: 'Masculino', 2: 'Feminino' });
  assert.deepEqual(sav.rows, [[23, 1, 'Lisboa', 4], [35.5, 2, 'Porto', 5], [null, 2, 'Coimbra é ótima', 3], [41, 1, 'Faro', null], [29, 2, 'Braga', 2]]);
}
// Escrever e voltar a ler.
const vars = [{ name: 'Região', label: 'Região do país', type: 'str', values: {} }, { name: 'nota', label: 'Nota final', type: 'num', values: { 1: 'Mau', 5: 'Excelente' } }];
const data = [['Norte', 1], ['Algarve', 5], ['', null]];
const back = S.readSav(S.writeSav(vars, data));
assert.deepEqual(back.rows, data);
assert.deepEqual(back.variables.map((v) => [v.name, v.label, v.type]), [['Região', 'Região do país', 'str'], ['nota', 'Nota final', 'num']]);
assert.deepEqual(back.variables[1].values, { 1: 'Mau', 5: 'Excelente' });
assert.throws(() => S.readSav(new Uint8Array(200)), /Não é um ficheiro .sav/);
console.log('Testes da Estatística passaram.');

// Análises para teses: valores de referência do SciPy 1.x e do statsmodels.
{
  const S = require('../src/js/statlib.js');
  const d = require('./fixtures/teses.json'); const r = d.r;
  const near = (a, b, tol, what) => { if (!(Math.abs(a - b) <= tol)) throw new Error(`${what}: ${a} ≠ ${b}`); };
  const sw = S.shapiroWilk(d.a); near(sw.W, r.sw[0], 1e-9, 'Shapiro-Wilk W'); near(sw.p, r.sw[1], 1e-6, 'Shapiro-Wilk p');
  near(S.shapiroWilk(d.x).p, r.sw2[1], 1e-6, 'Shapiro-Wilk p (n=40)');
  const kw = S.kruskalWallis([d.a, d.b, d.c]); near(kw.H, r.kw[0], 1e-9, 'Kruskal-Wallis H'); near(kw.p, r.kw[1], 1e-9, 'Kruskal-Wallis p');
  near(S.wilcoxon(d.pre, d.post).p, r.wil, 1e-9, 'Wilcoxon p');
  const t = S.postHoc([d.a, d.b, d.c]);
  [[0, 1], [0, 2], [1, 2]].forEach(([i, j], k) => near(t.find((o) => o.i === i && o.j === j).p, r.tuk[k], 1e-5, 'Tukey p'));
  near(S.ptukey(3.5, 3, 20), r.ptk, 1e-6, 'ptukey');
  const l = S.logistic(d.y, [d.x, d.x2]);
  l.coef.forEach((c, k) => { near(c.b, r.lg[k], 1e-8, 'logística B'); near(c.se, r.lg[3 + k], 1e-8, 'logística EP'); });
  near(l.p, r.lg[6], 1e-8, 'logística omnibus p');
  near(S.cronbach(d.it).alpha, r.alpha, 1e-12, 'alfa de Cronbach');
  console.log('ok — análises para teses');
}

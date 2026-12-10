'use strict';

const assert = require('node:assert/strict');
const F = require('../src/js/formula.js');

function sheet(obj) {
  const cells = {};
  for (const [a, v] of Object.entries(obj)) cells[a] = { v };
  const values = F.compute(cells);
  return (a) => {
    const v = values.get(a);
    return v instanceof F.FError ? v.code : v;
  };
}

let count = 0;
function test(name, fn) {
  fn();
  count++;
}

test('literais', () => {
  const v = sheet({ A1: '12', A2: '1,5', A3: 'olá', A4: '50%', A5: 'verdadeiro', A6: "'123" });
  assert.equal(v('A1'), 12);
  assert.equal(v('A2'), 1.5);
  assert.equal(v('A3'), 'olá');
  assert.equal(v('A4'), 0.5);
  assert.equal(v('A5'), true);
  assert.equal(v('A6'), '123');
});

test('aritmética e precedência', () => {
  const v = sheet({ A1: '=1+2*3', A2: '=(1+2)*3', A3: '=2^3^2', A4: '=-2^2', A5: '=10/4', A6: '=50%*200', A7: '=1.5e2' });
  assert.equal(v('A1'), 7);
  assert.equal(v('A2'), 9);
  assert.equal(v('A3'), 512);
  assert.equal(v('A4'), -4);
  assert.equal(v('A5'), 2.5);
  assert.equal(v('A6'), 100);
  assert.equal(v('A7'), 150);
});

test('referências e intervalos', () => {
  const v = sheet({ A1: '1', A2: '2', A3: '3', B1: 'texto', C1: '=A1+A2', C2: '=SUM(A1:A3)', C3: '=SOMA(A1:B3;10)', C4: '=$A$1*2' });
  assert.equal(v('C1'), 3);
  assert.equal(v('C2'), 6);
  assert.equal(v('C3'), 16);
  assert.equal(v('C4'), 2);
});

test('funções', () => {
  const v = sheet({
    A1: '4',
    A2: '8',
    A3: '',
    B1: '=AVERAGE(A1:A3)',
    B2: '=MÉDIA(A1:A2)',
    B3: '=MIN(A1:A2)&"-"&MAX(A1:A2)',
    B4: '=COUNT(A1:A3)',
    B5: '=IF(A1>3,"sim","não")',
    B6: '=SE(A1>10;1;2)',
    B7: '=ROUND(2.345,2)',
    B8: '=ARRED(-2.5)',
    B9: '=CONCAT("a",1,TRUE)',
    B10: '=AND(A1>1,A2>1)',
    B11: '=OU(A1>100;A2>100)',
    B12: '=SQRT(16)+ABS(-1)+MOD(7,3)+INT(2.9)',
    B13: '=LEN("olá")',
    B14: '=UPPER("abc")',
    B15: '=IFERROR(1/0,"erro")',
    B16: '=E(VERDADEIRO;A1=4)'
  });
  assert.equal(v('B1'), 6);
  assert.equal(v('B2'), 6);
  assert.equal(v('B3'), '4-8');
  assert.equal(v('B4'), 2);
  assert.equal(v('B5'), 'sim');
  assert.equal(v('B6'), 2);
  assert.equal(v('B7'), 2.35);
  assert.equal(v('B8'), -3);
  assert.equal(v('B9'), 'a1VERDADEIRO');
  assert.equal(v('B10'), true);
  assert.equal(v('B11'), false);
  assert.equal(v('B12'), 8);
  assert.equal(v('B13'), 3);
  assert.equal(v('B14'), 'ABC');
  assert.equal(v('B15'), 'erro');
  assert.equal(v('B16'), true);
});

test('erros', () => {
  const v = sheet({
    A1: '=1/0',
    A2: '=A1+1',
    A3: '=NAOEXISTE(1)',
    A4: '="a"+1',
    A5: '=B5',
    B5: '=A5',
    A6: '=1+',
    A7: '=ZZ1',
    A8: '=SUM(A1:A2)',
    A9: '=C1:C2',
    A10: '=IF(TRUE,1,1/0)',
    A11: '=constructor(1)'
  });
  assert.equal(v('A1'), '#DIV/0!');
  assert.equal(v('A2'), '#DIV/0!');
  assert.equal(v('A3'), '#NOME?');
  assert.equal(v('A4'), '#VALOR!');
  assert.equal(v('A5'), '#CICLO!');
  assert.equal(v('B5'), '#CICLO!');
  assert.equal(v('A6'), '#ERRO!');
  assert.equal(v('A7'), '#REF!');
  assert.equal(v('A8'), '#DIV/0!');
  assert.equal(v('A9'), '#VALOR!');
  assert.equal(v('A10'), 1);
  assert.equal(v('A11'), '#NOME?');
});

test('comparações', () => {
  const v = sheet({ A1: '=1<2', A2: '="a"="A"', A3: '=2<>2', A4: '=B9=0', A5: '=3>=3' });
  assert.equal(v('A1'), true);
  assert.equal(v('A2'), true);
  assert.equal(v('A3'), false);
  assert.equal(v('A4'), true);
  assert.equal(v('A5'), true);
});

test('formatação', () => {
  assert.equal(F.format(1.5), '1,5');
  assert.equal(F.format(0.1 + 0.2), '0,3');
  assert.equal(F.format(1234567), '1234567');
  assert.equal(F.format(true), 'VERDADEIRO');
  assert.equal(F.format(null), '');
  assert.equal(F.format(new F.FError('#REF!')), '#REF!');
});

test('deslocar fórmulas', () => {
  assert.equal(F.shiftFormula('=A1+B2', 1, 1), '=B2+C3');
  assert.equal(F.shiftFormula('=$A$1+A$1+$A1', 2, 2), '=$A$1+C$1+$A3');
  assert.equal(F.shiftFormula('=SUM(A1:A3)&"A1"', 0, 1), '=SUM(B1:B3)&"A1"');
  assert.equal(F.shiftFormula('=A1', -1, 0), '=#REF!');
  assert.equal(F.shiftFormula('=LOG10(A1)', 1, 0), '=LOG10(A2)');
  assert.equal(F.shiftFormula('texto A1', 1, 1), 'texto A1');
});

test('nomes de colunas', () => {
  assert.equal(F.colName(0), 'A');
  assert.equal(F.colName(25), 'Z');
  assert.equal(F.colName(26), 'AA');
  assert.deepEqual(F.parseAddr('C7'), { c: 2, r: 6 });
});

test('procura e funções condicionais', () => {
  const v = sheet({
    A1: 'maçã', B1: '3', C1: '0,5',
    A2: 'pera', B2: '10', C2: '0,8',
    A3: 'maçã', B3: '7', C3: '0,6',
    E1: '=SOMA.SE(A1:A3;"maçã";B1:B3)',
    E2: '=SUMIF(B1:B3,">5")',
    E3: '=CONTAR.SE(A1:A3;"maçã")',
    E4: '=COUNTIF(B1:B3,"<>10")',
    E5: '=PROCV("pera";A1:C3;3;FALSO)',
    E6: '=VLOOKUP("kiwi",A1:C3,2,FALSE)',
    E7: '=VLOOKUP(8,B1:C3,2)',
    E8: '=PROCV("pera";A1:C3;9;FALSO)'
  });
  assert.equal(v('E1'), 10);
  assert.equal(v('E2'), 17);
  assert.equal(v('E3'), 2);
  assert.equal(v('E4'), 2);
  assert.equal(v('E5'), 0.8);
  assert.equal(v('E6'), '#N/D');
  assert.equal(v('E7'), 0.5);
  assert.equal(v('E8'), '#REF!');
});

test('datas, procuras, texto e finanças', () => {
  const v = sheet({
    A1: '10', A2: '20', A3: '30', B1: 'a', B2: 'b', B3: 'c', D1: '01/02/1990', D2: '15/06/2026',
    E1: '=DATADIF(D1;D2;"Y")', E2: '=ORDEM(30;A1:A3)', E3: '=DATA(2026;2;29)', E4: '=ANO(D2)', E5: '=DIA.SEMANA("08/12/2026";2)',
    E6: '=PROCX("b";B1:B3;A1:A3)', E7: '=ÍNDICE(A1:A3;CORRESP(30;A1:A3;0))', E8: '=ESQUERDA("Lisboa";3)&DIREITA("Lisboa";2)',
    E9: '=ARRED(PGTO(5%/12;12;1000);2)', E10: '=D2-D1', E11: '=DIATRABALHOTOTAL("01/12/2026";"08/12/2026")', E12: '=PROCX("z";B1:B3;A1:A3;"nada")',
    E13: '=SUBSTITUIR("a-b";"-";"+")', E14: '=ARRED.PARA.CIMA(1.21;1)', E15: '=MÊS(D2)'
  });
  assert.equal(v('E1'), 36);
  assert.equal(v('E2'), 1);
  assert.equal(v('E3'), '01/03/2026');
  assert.equal(v('E4'), 2026);
  assert.equal(v('E5'), 2);
  assert.equal(v('E6'), 20);
  assert.equal(v('E7'), 30);
  assert.equal(v('E8'), 'Lisoa');
  assert.equal(v('E9'), -85.61);
  assert.equal(v('E10'), 13283);
  assert.equal(v('E11'), 6);
  assert.equal(v('E12'), 'nada');
  assert.equal(v('E13'), 'a+b');
  assert.equal(v('E14'), 1.3);
  assert.equal(v('E15'), 6);
});

// Funções acrescentadas na 1.35. Valores de referência calculados pelo LibreOffice Calc.
test('compatibilidade com o Excel (1.35)', () => {
  const base = { A1: '1', A2: '2', A3: '3', A4: '4', A5: '5', A6: '6', B1: 'x', B2: 'y', B3: 'x', B4: 'x', B5: 'y', B6: 'x', C1: '2', C2: '4', C3: '5', C4: '4', C5: '5', C6: '7', D1: '1', E1: '2', F1: '3', D2: 'a', E2: 'b', F2: 'c', G1: '-1000', G2: '200', G3: '300', G4: '400', G5: '500' };
  const cases = [
    ['IFS(A1>5,"a",A1>0,"b")', 'b'], ['_xlfn.SWITCH(A2,1,"um",2,"dois","outro")', 'dois'], ['AVERAGEIFS(A1:A6,A1:A6,">1")', 4], ['MAXIFS(A1:A6,B1:B6,"x")', 6], ['MINIFS(A1:A6,B1:B6,"x")', 1],
    ['HLOOKUP(2,D1:F2,2,FALSE)', 'b'], ['LOOKUP(3.5,A1:A6)', 3], ['LOOKUP(3,A1:A6,C1:C6)', 5], ['CHOOSE(2,"a","b","c")', 'b'], ['TEXT(0.256,"0.0%")', '25,6%'], ['TEXT(45000,"dd/mm/yyyy")', '15/03/2023'],
    ['VALUE("12.5")', 12.5], ['FIND("b","abcb")', 2], ['SEARCH("B*","aabcd")', 3], ['REPLACE("abcdef",2,3,"X")', 'aXef'], ['REPT("ab",3)', 'ababab'], ['PROPER("olá mundo novo")', 'Olá Mundo Novo'],
    ['TEXTJOIN("-",TRUE,A1:A3,"",B1)', '1-2-3-x'], ['EXACT("a","A")', false], ['ISBLANK(H9)', true], ['ISERROR(1/0)', true], ['ISERR(NA())', false], ['IFNA(NA(),7)', 7],
    ['CEILING(4.3,2)', 6], ['FLOOR(4.7,2)', 4], ['TRUNC(-4.567,2)', -4.56], ['LOG(8,2)', 3], ['LARGE(A1:A6,2)', 5], ['SMALL(A1:A6,2)', 2], ['SUBTOTAL(9,A1:A6)', 21], ['SUBTOTAL(104,A1:A6)', 6],
    ['EOMONTH(45000,1)', '30/04/2023'], ['EDATE(45016,1)', '30/04/2023'], ['HOUR(0.75)', 18], ['MINUTE(0.7534)', 4], ['SECOND(0.75341)', 55], ['WEEKNUM(45000)', 11], ['WEEKNUM(45000,2)', 12], ['ISOWEEKNUM(45000)', 11],
    ['WORKDAY(45000,10)', '29/03/2023'], ['YEARFRAC(44000,45000)', 2.74166666666667], ['YEARFRAC(44000,45000,1)', 2.7378507871321], ['DAYS(45000,44000)', 1000],
    ['FV(0.05/12,120,-100)', 15528.2279445667], ['PV(0.05/12,120,-100)', 9428.13503282347], ['NPV(0.1,-1000,300,400,500)', -19.1243767502221], ['IRR(G1:G5)', 0.128257269001674], ['RATE(60,-200,10000)', 0.00618341316125352], ['NPER(0.01,-100,1000)', 10.5886444594232],
    ['PERCENTILE(A1:A6,0.3)', 2.5], ['QUARTILE(A1:A6,3)', 4.75], ['CORREL(A1:A6,C1:C6)', 0.87831006565368], ['CHAR(65)', 'A'], ['CODE("a")', 97], ['ODD(2.5)', 3], ['EVEN(-1.5)', -2], ['MROUND(17,5)', 15],
    ['SUMSQ(A1:A3)', 14], ['AVERAGEA(A1:B6)', 1.75], ['XOR(TRUE,FALSE,TRUE)', false], ['SUM(A:A)', 21], ['ROW(C5)', 5], ['COLUMN(D2)', 4], ['ROWS(A1:A6)', 6], ['COLUMNS(A1:F1)', 6],
    ['SUM(OFFSET(A1,1,0,3,1))', 9], ['INDIRECT("A3")', 3], ['SUM(INDIRECT("A1:A4"))', 10], ['_xlfn.CEILING.MATH(-4.3)', -4], ['FLOOR.MATH(4.7)', 4], ['_xlfn.LET(_xlpm.x,A2*2,_xlpm.x+1)', 5], ['COUNTA(B:B)', 6], ['INDEX(A1:C6,MATCH(4,A1:A6,0),3)', 4],
    ['SE.S(A1>5;"a";VERDADEIRO;"c")', 'c'], ['MAXIMO.SE.S(A1:A6;B1:B6;"y")', 5], ['TEXTO(1234.5;"0,00")', '1234,50'], ['É.CÉL.VAZIA(H1)', true], ['FIMMÊS("15/01/2024";1)', '29/02/2024'], ['SOMA(1:1)', -991]
  ];
  const cells = { ...base };
  cases.forEach(([f], i) => { cells['J' + (i + 10)] = '=' + f; });
  const v = sheet(cells);
  cases.forEach(([f, want], i) => {
    const got = v('J' + (i + 10));
    if (typeof want === 'number') assert.ok(typeof got === 'number' && Math.abs(got - want) < 1e-9 * Math.max(1, Math.abs(want)), `${f}: ${got} ≠ ${want}`);
    else assert.equal(got, want, f);
  });
  // Gravação para o Excel: nomes ingleses e prefixo _xlfn. nas funções recentes.
  assert.equal(F.toExcel('=DESVPAD(A1:A3)+PROCX(1;A1:A2;B1:B2)+SE.S(A1>1;2)'), '_xlfn.STDEV.S(A1:A3)+_xlfn.XLOOKUP(1,A1:A2,B1:B2)+_xlfn.IFS(A1>1,2)');
});

console.log(`${count} grupos de testes passaram.`);

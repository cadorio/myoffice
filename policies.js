'use strict';

// Políticas da empresa: politicas.json ao lado do executável (no macOS, em Contents/MacOS).
// O departamento de informática edita este ficheiro (ou distribui-o por GPO/Intune) e as regras
// valem para todos os utilizadores do computador. Sem o ficheiro, nada fica restringido.
//
// {
//   "edicao": "empresa",              mostra "MyOffice Empresa"
//   "programas": ["writer", ...],     só estes programas abrem (além da escolha no instalador)
//   "iaOnline": false,                desliga a IA online
//   "servidoresBaseDados": false,     proíbe ligações a MySQL, PostgreSQL e SQL Server
//   "guardarPalavrasPasse": false     não deixa guardar palavras-passe de servidores
// }
const fs = require('fs');
const path = require('path');

const PROGRAMS = ['writer', 'sheets', 'slides', 'draw', 'notes', 'projects', 'image', 'pdf', 'db', 'stats', 'assistant'];
let cache;

function file() {
  return path.join(path.dirname(process.execPath), 'politicas.json');
}

function read() {
  if (cache !== undefined) return cache;
  cache = {};
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      if (raw.edicao === 'empresa') cache.edicao = 'empresa';
      if (Array.isArray(raw.programas)) cache.programas = raw.programas.filter((p) => PROGRAMS.includes(p));
      for (const k of ['iaOnline', 'servidoresBaseDados', 'guardarPalavrasPasse']) if (typeof raw[k] === 'boolean') cache[k] = raw[k];
    }
  } catch { /* sem políticas */ }
  return cache;
}

const edition = () => read().edicao || null;
// Um programa é permitido se a lista não existir ou o incluir.
const allowsProgram = (id) => !read().programas || read().programas.includes(id);
// Regras de sim/não: só "false" escrito no ficheiro proíbe.
const allows = (key) => read()[key] !== false;

module.exports = { read, edition, allowsProgram, allows, _reset: () => { cache = undefined; } };

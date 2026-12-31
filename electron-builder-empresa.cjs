'use strict';

// MyOffice Empresa: a mesma aplicação, com os programas para o trabalho de escritório e o
// ficheiro de políticas (politicas.json) ao lado do executável, que o departamento de informática
// pode alterar. Os atalhos têm os mesmos nomes do MyOffice normal: instale uma só edição por computador.
//   npx electron-builder --config electron-builder-empresa.cjs --win
const base = require('./package.json').build;

const empresaFiles = [{ from: 'build/empresa', to: '.', filter: ['politicas.json', 'programas.txt'] }];

module.exports = {
  ...base,
  appId: 'com.github.cadorio.myoffice.empresa',
  productName: 'MyOffice Empresa',
  directories: { ...base.directories, output: 'dist-empresa' },
  // Cada sistema tem a sua lista (as listas gerais juntam-se às de cada sistema).
  win: { ...base.win, extraFiles: empresaFiles },
  nsis: {
    ...base.nsis,
    shortcutName: 'MyOffice Empresa',
    artifactName: 'MyOffice-Empresa-Setup-${version}.${ext}',
    uninstallDisplayName: 'MyOffice Empresa ${version}'
  },
  msi: {
    ...base.msi,
    upgradeCode: '3a9e6f02-5c1d-4b7e-a8f3-91d2c4e7b650',
    shortcutName: 'MyOffice Empresa',
    menuCategory: 'MyOffice Empresa',
    artifactName: 'MyOffice-Empresa-${version}-x64.msi'
  },
  // No macOS vão para Contents/Resources (ficheiros em Contents/MacOS impedem a assinatura).
  mac: { ...base.mac, artifactName: 'MyOffice-Empresa-${version}-mac-${arch}.${ext}', extraResources: [{ ...empresaFiles[0] }] },
  dmg: { ...base.dmg, title: 'MyOffice Empresa ${version}', artifactName: 'MyOffice-Empresa-${version}-mac-${arch}.${ext}' },
  linux: {
    ...base.linux,
    extraFiles: empresaFiles,
    synopsis: 'Suite de escritório para empresas, privada e sem nuvem',
    description: 'Texto, Folhas, Diapositivos, Desenho, Notas, Projetos, PDF, Bases de dados e Assistente, com políticas centralizadas.',
    artifactName: 'MyOffice-Empresa-${version}-linux-${arch}.${ext}',
    executableName: 'myoffice-empresa'
  },
  deb: { ...base.deb, artifactName: 'MyOffice-Empresa-${version}-linux-${arch}.${ext}', packageName: 'myoffice-empresa' },
  appImage: { ...base.appImage, artifactName: 'MyOffice-Empresa-${version}-linux-${arch}.${ext}' }
};

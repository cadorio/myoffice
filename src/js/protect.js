// Documentos protegidos por palavra-passe.
//
// O documento é cifrado com AES-256-GCM (Web Crypto), com uma chave derivada da palavra-passe por
// PBKDF2-SHA-256 com 600 000 iterações e sal aleatório. O GCM também deteta qualquer alteração ao
// ficheiro: uma palavra-passe errada ou um ficheiro adulterado dão o mesmo erro, sem revelar nada.
// A palavra-passe nunca é gravada; sem ela o documento não pode ser recuperado.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.MO = root.MO || {}).Protect = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const FORMAT = 'myoffice-encrypted';
  const ITERATIONS = 600000;
  const MIN_LENGTH = 8;
  const subtle = () => (globalThis.crypto && globalThis.crypto.subtle) || require('crypto').webcrypto.subtle;
  const random = (n) => (globalThis.crypto && globalThis.crypto.getRandomValues ? globalThis.crypto : require('crypto').webcrypto).getRandomValues(new Uint8Array(n));

  const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

  async function keyFor(password, salt, iterations) {
    const base = await subtle().importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  function isEncrypted(content) {
    if (typeof content !== 'string' || content.length > 200 * 1024 * 1024) return false;
    const head = content.slice(0, 200);
    if (!head.includes(FORMAT)) return false;
    try { return JSON.parse(content).format === FORMAT; } catch { return false; }
  }

  // Força mínima: pelo menos 8 caracteres e não só um tipo de carácter repetido.
  function weakness(password) {
    if (typeof password !== 'string' || password.length < MIN_LENGTH) return `A palavra-passe tem de ter pelo menos ${MIN_LENGTH} caracteres.`;
    if (/^(.)\1+$/.test(password)) return 'A palavra-passe não pode ser o mesmo carácter repetido.';
    if (/^(12345678|123456789|1234567890|password|palavrapasse|qwertyui|abcdefgh)$/i.test(password)) return 'Essa palavra-passe é demasiado comum.';
    return null;
  }

  // ext: a extensão do documento (fica visível, para o MyOffice saber que programa o abre).
  async function encrypt(text, password, ext) {
    const salt = random(16);
    const iv = random(12);
    const key = await keyFor(password, salt, ITERATIONS);
    const data = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(FORMAT + ':' + (ext || '')) }, key, new TextEncoder().encode(text)));
    return JSON.stringify({ format: FORMAT, version: 1, ext: ext || '', cipher: 'AES-256-GCM', kdf: 'PBKDF2-SHA-256', iterations: ITERATIONS, salt: b64(salt), iv: b64(iv), data: b64(data) });
  }

  async function decrypt(content, password) {
    let box;
    try { box = JSON.parse(content); } catch { throw new Error('O ficheiro protegido está danificado.'); }
    if (!box || box.format !== FORMAT || box.version !== 1) throw new Error('Formato de ficheiro protegido desconhecido.');
    const iterations = Number(box.iterations);
    if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 10000000) throw new Error('O ficheiro protegido está danificado.');
    try {
      const key = await keyFor(password, unb64(box.salt), iterations);
      const plain = await subtle().decrypt({ name: 'AES-GCM', iv: unb64(box.iv), additionalData: new TextEncoder().encode(FORMAT + ':' + (box.ext || '')) }, key, unb64(box.data));
      return new TextDecoder().decode(plain);
    } catch {
      throw new Error('Palavra-passe incorreta, ou o ficheiro foi alterado.');
    }
  }

  return { FORMAT, isEncrypted, weakness, encrypt, decrypt };
});

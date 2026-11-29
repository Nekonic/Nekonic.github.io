/**
 * 빌드 전에 비공개 블록 비밀번호 키(Argon2id)를 미리 계산해 둠 → .secrets-repo/_secrets/.pwkeys.json
 * (Astro 콘텐츠 로더 안에서 Argon2id를 돌리면 가끔 그 글이 오류 없이 빠져서 빌드 밖으로 뺌)
 * 비공개 블록 안 PDF는 파일마다 무작위 키로 암호화해 public/_sf/ 에 둠 (키는 블록 암호문 안에만 들어감).
 * 공개 예정일이 지난 블록의 PDF는 public/_sr/ 에 그대로 복사.
 * 원문(.secrets-repo)이 없으면 아무것도 안 함. npm run build 가 먼저 실행함.
 */
import fs from 'node:fs';
import path from 'node:path';
import { webcrypto as crypto } from 'node:crypto';
import { argon2id } from 'hash-wasm';
import { secretBlocks, isReleased } from '../src/lib/md-blocks.mjs';
import { ARGON, SECRETS_DIR, PWKEYS_FILE, SF_DIR, SR_DIR, FILEKEYS_FILE, SECRET_PDF_RE } from '../src/lib/secret-config.mjs';

const out = {}, files = {};
fs.rmSync(SF_DIR, { recursive: true, force: true });
fs.rmSync(SR_DIR, { recursive: true, force: true });
if (fs.existsSync(SECRETS_DIR)) {
  // Astro 콘텐츠 캐시는 공개 글 내용만 보고 다시 그릴지 정함 → 비공개 원문만 바뀌면 예전 결과가 남으므로 지움
  // (GitHub Actions는 매번 새로 받아서 상관없고, 로컬 빌드용)
  fs.rmSync('node_modules/.astro/data-store.json', { force: true });
  for (const name of fs.readdirSync(SECRETS_DIR)) {
    if (!name.endsWith('.md')) continue;
    const blocks = secretBlocks(fs.readFileSync(path.join(SECRETS_DIR, name), 'utf8'));
    const text = fs.readFileSync(path.join(SECRETS_DIR, name), 'utf8');
    for (let i = 0; i < blocks.length; i++) {
      // PDF
      const inner = text.slice(blocks[i].innerStart, blocks[i].innerEnd);
      for (const url of new Set(inner.match(SECRET_PDF_RE) || [])) {
        const rel = decodeURI(url.slice('/_secret/'.length));
        const src = path.resolve(SECRETS_DIR, rel);
        if (!src.startsWith(SECRETS_DIR + path.sep) || !fs.existsSync(src)) throw new Error('[secret-prepare] 비공개 PDF가 없음: ' + name + ' #' + (i + 1) + ' ' + rel);
        if (isReleased(blocks[i].attrs.until)) {
          fs.mkdirSync(path.dirname(path.join(SR_DIR, rel)), { recursive: true });
          fs.copyFileSync(src, path.join(SR_DIR, rel));
          continue;
        }
        const fk = crypto.getRandomValues(new Uint8Array(32));
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const key = await crypto.subtle.importKey('raw', fk, 'AES-GCM', false, ['encrypt']);
        const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, fs.readFileSync(src)));
        const id = Buffer.from(crypto.getRandomValues(new Uint8Array(12))).toString('hex');
        fs.mkdirSync(SF_DIR, { recursive: true });
        fs.writeFileSync(path.join(SF_DIR, id + '.bin'), Buffer.concat([Buffer.from(iv), Buffer.from(ct)]));
        files[name + '#' + (i + 1) + '#' + url] = { url: '/_sf/' + id + '.bin', fk: Buffer.from(fk).toString('base64'), name: path.basename(rel) };
      }
      const pw = blocks[i].attrs.pw;
      if (!pw) continue;
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const key = await argon2id({ password: pw.normalize('NFC'), salt, ...ARGON, hashLength: 32, outputType: 'hex' });
      out[name + '#' + (i + 1)] = { pw: pw.normalize('NFC'), salt: Buffer.from(salt).toString('base64'), key };
    }
  }
  fs.writeFileSync(PWKEYS_FILE, JSON.stringify(out));
  fs.writeFileSync(FILEKEYS_FILE, JSON.stringify(files));
}
console.log('[secret-prepare] 비밀번호 블록 ' + Object.keys(out).length + '개, 비공개 PDF ' + Object.keys(files).length + '개');
